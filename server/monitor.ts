import type { Database } from 'bun:sqlite';
import { resolve, statusHours, supportsUpdates } from '../shared/live';
import type { Flight, Match, Report, Search, Settings } from '../shared/model';
import { statusUnits } from '../shared/status-checks';
import type { Remote } from '../shared/sync';
import type { Providers } from './provider';
import { matchingReport } from './provider/aerodatabox/flights';
import { createHooks, initHooks } from './provider/aerodatabox/hooks';
import { createObservations, initObservations, type Watch } from './monitor/observations';
import { rank, timing, type Window } from './monitor/plan';
import { createPush, initPush } from './monitor/push';
import type { Store } from './store';

const minute = 60_000;
const regionalMessage = 'Some regional updates are temporarily unavailable.';

interface Job {
  f: Flight;
  watch: Watch;
  window: Window;
  paid: boolean;
  priority: number;
}

export function initMonitoring(db: Database) {
  initObservations(db);
  initHooks(db);
  initPush(db);
}

export function createMonitor(
  db: Database,
  store: Store,
  providers: Providers,
  settings: () => Settings,
  contact?: string,
) {
  const { primary, name } = providers;
  const exclusive = name === 'FlightAware';
  const regional = exclusive ? undefined : providers.regional;
  const cost = statusUnits[name];
  const horizon = statusHours[name] * 60 * minute;
  const quotaMessage = exclusive
    ? 'FlightAware monthly budget exhausted.'
    : 'AeroDataBox quota exhausted. Regional updates may still be available.';
  const statusMessage = `${name} status updates are temporarily unavailable.`;
  const url = URL.parse(process.env.PUBLIC_URL ?? '');
  const publicUrl =
    url?.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash
      ? url.href.replace(/\/$/, '')
      : undefined;
  const observations = createObservations(db, store, settings, name);
  const hooks = exclusive ? undefined : createHooks(db, providers.primary, store.account, publicUrl);
  const push = createPush(db, store.account, publicUrl, contact);
  const pending = new Map<Watch, Promise<string | undefined>>();
  const offers = new Map<string, Match>();
  let ticking: Promise<void> | undefined;
  let stopping: Promise<void> | undefined;
  let generation = 0;
  let reserved = 0;
  let primaryFailed = 0;
  let regionalFailed = 0;
  observations.prune(Date.now());

  function apply(watch: Watch, reports: Report[], regionalSuccess: boolean, attempted: boolean) {
    const alert = observations.apply(watch, reports, regionalSuccess, attempted, Date.now());
    if (alert?.owner) push.notify(alert.id, alert.uncertain);
    if (alert?.token) push.notifyTrip(alert.token);
  }

  // Keep a short, host-only handoff from the lookup to confirmation, not a second billable lookup.
  async function search(query: Search) {
    if (stopping || !primary.usage().enabled) throw new Error('Flight search is not configured.');
    const before = generation;
    const matches = await primary.search(query);
    if (before !== generation) throw new Error('Flight search changed. Try again.');
    for (const match of matches) {
      if (match.report) offers.set(match.flight.id, match);
    }
    return matches;
  }

  function confirmed(rows: Remote[]) {
    if (!offers.size) return;
    for (const { id, flight } of rows) {
      const match = offers.get(id);
      if (!match || !flight) continue;
      offers.delete(id);
      const original = match.flight;
      if (
        flight.source === original.source &&
        flight.number === original.number &&
        flight.operatingNumber === original.operatingNumber &&
        flight.date === original.date &&
        flight.from === original.from &&
        flight.to === original.to &&
        flight.departure === original.departure &&
        match.report &&
        Date.now() - Date.parse(match.report.fetched) < 10 * minute
      ) {
        apply(observations.watch(flight), [match.report], false, false);
      }
    }
  }

  async function fetchReports(f: Flight, watch: Watch, request: boolean) {
    if (!observations.current(watch)) return;
    const before = generation;
    const usage = request ? primary.usage() : undefined;
    const attempted = !!usage?.enabled && usage.used + cost <= usage.limit;
    let update: Report | undefined;
    let error: string | undefined;
    if (attempted) {
      try {
        update = await primary.refresh(f);
        primaryFailed = 0;
      } catch {
        primaryFailed = Date.now();
        error = statusMessage;
      }
    } else if (usage?.enabled) error = quotaMessage;

    if (attempted && (generation !== before || !observations.current(watch))) return;
    let local: Report[] | undefined;
    if (regional) {
      // The mainland fallback needs the most recent ADB observation first.
      const current = update ?? watch.reports.find((r) => r.source === name);
      try {
        local = await regional.refresh(f, current);
      } catch {
        regionalFailed = Date.now();
        error ??= regionalMessage;
      }
    }
    if (generation !== before) return;
    const incoming = update ? [update, ...(local ?? [])] : (local ?? []);
    apply(watch, incoming, local !== undefined, attempted);
    if (!incoming.length && error) return error;
    if (!incoming.length && !watch.reports.length) return 'No matching flight report is available yet.';
  }

  function check(f: Flight, watch: Watch, request: boolean) {
    const active = pending.get(watch);
    if (active) return active;
    const work = fetchReports(f, watch, request).finally(() => pending.delete(watch));
    pending.set(watch, work);
    return work;
  }

  async function refresh(flight: Flight) {
    const f = store.flight(flight.id);
    if (!f || f.outcome !== 'planned') return;
    if (stopping || !primary.usage().enabled) throw new Error('Flight refresh is not configured.');
    if (!supportsUpdates(f, name)) throw new Error('Switch back to the original provider to refresh this flight.');
    const watch = observations.watch(f);
    const now = Date.now();
    const { number, departure } = timing(f, undefined, now);
    if (exclusive && departure > now + horizon)
      throw new Error(`FlightAware status starts ${statusHours.FlightAware} hours before departure.`);
    const error = await check(f, watch, !!number && now - watch.checked >= minute);
    if (error) throw new Error(error);
  }

  async function run() {
    const before = generation;
    const now = Date.now();
    observations.prune(now);
    for (const [id, { report }] of offers) {
      if (!report || Date.parse(report.fetched) <= now - 10 * minute) offers.delete(id);
    }
    const jobs: Job[] = [];
    const wanted = new Set<string>();
    const { enabled } = primary.usage();
    reserved = 0;
    for (const f of store.flights()) {
      if (f.outcome !== 'planned') continue;
      let window = timing(f, undefined, now);
      if (window.departure > now + horizon) continue;
      const watch = observations.watch(f);
      if (watch.reports.length) window = timing(f, resolve(watch.reports, now), now);
      if (window.overdue) {
        store.setOutcome(f.id, 'review');
        continue;
      }
      const paid = enabled && supportsUpdates(f, name) && !!window.number;
      if (paid) {
        if (hooks && window.webhook && window.number) wanted.add(window.number);
        reserved += window.reserve * cost;
      }
      if (paid || regional) jobs.push({ f, watch, window, paid, priority: 0 });
    }

    const covered = enabled ? await hooks?.reconcile(wanted, reserved, now) : undefined;
    if (generation !== before) return;
    const { checkFrequency } = settings();
    for (const job of jobs) {
      if (!job.paid) continue;
      const mode = covered?.has(job.window.number ?? '') ? 'webhook' : name;
      job.priority = rank(job.window, job.watch.checked, now, mode, job.f.checkFrequency ?? checkFrequency);
    }
    jobs.sort((a, b) => b.priority - a.priority || a.window.arrival - b.window.arrival);
    const { used, limit } = primary.usage();
    let remaining = limit - used;
    let requests = 0;
    await Promise.all(
      jobs.map(({ f, watch, priority }) => {
        // Keep at most two paid requests in the provider queue per tick. In
        // low-quota mode final reports take precedence over routine checks.
        const floor = priority === 5 ? 0 : !exclusive && priority >= 3 ? cost : reserved;
        const request = priority > 0 && requests < 2 && remaining >= floor + cost;
        if (request) {
          requests++;
          remaining -= cost;
        }
        if (request || regional) return check(f, watch, request);
      }),
    );
  }

  function tick() {
    if (stopping) return Promise.resolve();
    ticking ??= run().finally(() => {
      ticking = undefined;
    });
    return ticking;
  }

  async function webhook(secret: string, input: unknown): Promise<boolean> {
    if (stopping || !hooks || providers.name !== 'AeroDataBox') return false;
    const number = hooks.authenticate(secret, input);
    if (!number) return false;
    let items: Match[];
    try {
      items = providers.primary.webhook(input);
    } catch {
      return false;
    }
    const now = Date.now();
    for (const f of store.flights()) {
      if (f.outcome !== 'planned' || !supportsUpdates(f, name)) continue;
      const window = timing(f, undefined, now);
      if (!window.started || window.overdue || number !== window.number) continue;
      const report = matchingReport(f, number, items);
      if (report) apply(observations.watch(f), [report], false, false);
    }
    // Acknowledge valid notifications for other routes/dates without
    // retaining their contents or requesting a paid delivery retry.
    return true;
  }

  function health(): { publicKey: string; message?: string; alerts: boolean } {
    const { enabled, used, limit } = primary.usage();
    const remaining = limit - used;
    const recent = Date.now() - 30 * minute;
    const alerts = enabled && !!hooks && !!publicUrl && !hooks.interrupted && remaining >= cost;
    let message: string | undefined;
    if (enabled) {
      if (remaining < cost) message = quotaMessage;
      else if (hooks?.interrupted)
        message = 'AeroDataBox alerts interrupted. Using recovery checks where quota allows.';
      else if (hooks && !publicUrl)
        message = 'Set an HTTPS public URL for AeroDataBox alerts. Recovery checks still run.';
      else if (remaining < reserved + cost) message = `${name} quota is low. Prioritizing arrival checks.`;
      else if (primaryFailed > recent) message = statusMessage;
    }
    if (!message && regionalFailed > recent) message = regionalMessage;
    if (push.interrupted) message = 'Some device notifications could not be delivered.';
    return { publicKey: push.publicKey, alerts, message };
  }

  function clear() {
    generation++;
    hooks?.clear();
    offers.clear();
    observations.clear();
    reserved = primaryFailed = regionalFailed = 0;
  }

  async function drain() {
    primary.stop?.();
    clear();
    // A pending subscribe can still return a remote ID after clear(). Wait
    // for it to be recorded before retiring subscriptions with the old key.
    await ticking;
    await hooks?.retireAll();
  }

  return {
    tick,
    stop() {
      return stopping ??= drain();
    },
    search,
    confirmed,
    refresh,
    webhook,
    reports: observations.reports,
    health,
    clear,
    subscribe: push.subscribe,
    unsubscribe: push.unsubscribe,
    tripPush: push.tripPush,
  };
}
