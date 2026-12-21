import type { Database } from 'bun:sqlite';
import { expiresAt, resolve } from '../../shared/live';
import type { Flight, Provider, Report, Settings } from '../../shared/model';
import type { Store } from '../store';
import { changes, type Seen } from './changes';
import { outcome, timing } from './plan';

const onlineOnly = (r: Report) => r.source === 'VariFlight' || r.source === 'ODPT';
const permitted = (r: Report) => !onlineOnly(r);

export interface Watch {
  id: string;
  leg: string;
  checked: number;
  reports: Report[];
  seen: Seen;
}

type Row = Omit<Watch, 'seen' | 'reports'> & { reports: string; seen: string };

export function initObservations(db: Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS monitor_legs (
    account TEXT NOT NULL, id TEXT NOT NULL, leg TEXT NOT NULL, checked INTEGER NOT NULL,
    reports TEXT NOT NULL, seen TEXT NOT NULL, PRIMARY KEY (account, id)
  ) WITHOUT ROWID`);
}

export function createObservations(db: Database, store: Store, settings: () => Settings, provider: Provider) {
  initObservations(db);
  const { account } = store;
  // Switching providers invalidates both cached observations and the alert comparison.
  const prefix = provider === 'FlightAware' ? 'FlightAware:' : '';
  function identity(f: Flight) {
    return prefix + JSON.stringify([
      f.date,
      f.number,
      f.operatingNumber,
      f.from,
      f.to,
      f.departure ?? f.actualDeparture ?? f.takeoff,
      f.arrival,
    ]);
  }

  const save = db.query('INSERT OR REPLACE INTO monitor_legs VALUES (?, ?, ?, ?, ?, ?)');
  const remove = db.query('DELETE FROM monitor_legs WHERE account = ? AND id = ?');
  const watches = new Map<string, Watch>();
  const rows = db.query<Row, [string]>('SELECT id, leg, checked, reports, seen FROM monitor_legs WHERE account = ?');
  for (const row of rows.iterate(account)) {
    watches.set(row.id, { ...row, reports: JSON.parse(row.reports), seen: JSON.parse(row.seen) });
  }

  function persist(w: Watch) {
    save.run(account, w.id, w.leg, w.checked, JSON.stringify(w.reports.filter(permitted)), JSON.stringify(w.seen));
  }

  function watch(f: Flight): Watch {
    const old = watches.get(f.id);
    const leg = identity(f);
    if (old?.leg === leg) return old;
    if (old) remove.run(account, f.id);
    const next: Watch = { id: f.id, leg, checked: 0, reports: [], seen: {} };
    watches.set(f.id, next);
    return next;
  }

  function prune(now: number) {
    for (const [id, w] of watches) {
      const f = store.flight(id);
      const kept = w.reports.filter((r) => expiresAt(r) > now);
      if (
        !f ||
        identity(f) !== w.leg ||
        (!kept.length && (f.outcome !== 'planned' || (w.checked > 0 && w.checked < now - 6 * 86400_000)))
      ) {
        watches.delete(id);
        remove.run(account, id);
      } else if (kept.length !== w.reports.length) {
        const dirty = w.reports.some((r) => permitted(r) && !(expiresAt(r) > now));
        w.reports = kept;
        if (dirty) persist(w);
      }
    }
  }

  function reports(): Record<string, Report[]> {
    prune(Date.now());
    const result: Record<string, Report[]> = {};
    for (const [id, w] of watches) if (w.reports.length) result[id] = w.reports;
    return result;
  }

  // The owner can delete, replace, correct or mute a leg during a request.
  function current(w: Watch) {
    const f = store.flight(w.id);
    if (watches.get(w.id) === w && f?.outcome === 'planned' && identity(f) === w.leg) return f;
  }

  function apply(w: Watch, incoming: Report[], regional: boolean, attempted: boolean, now: number) {
    const f = current(w);
    if (!f) return;
    const previous = w.reports;
    const bySource = new Map(previous.map((r) => [r.source, r]));
    if (regional) bySource.delete('ODPT');
    let updated = false;
    let dirty = attempted || previous.some((r) => permitted(r) && !(expiresAt(r) > now));
    if (attempted) w.checked = now;
    for (const report of incoming) {
      const expires = expiresAt(report);
      if (!(expires > now) || Date.parse(report.fetched) > now + 5 * 60_000) continue;
      const old = bySource.get(report.source);
      if (
        old &&
        (Date.parse(report.at) < Date.parse(old.at) ||
          (report.at === old.at && Date.parse(report.fetched) <= Date.parse(old.fetched)))
      )
        continue;
      bySource.set(
        report.source,
        expires === Date.parse(report.validUntil)
          ? report
          : { ...report, validUntil: new Date(expires).toISOString() },
      );
      if (report.source === provider) w.checked = now;
      if (report.source !== 'FAA') updated = true;
      if (permitted(report)) dirty = true;
    }
    w.reports = [...bySource.values()].filter((r) => expiresAt(r) > now);
    if (!updated) {
      if (dirty) persist(w);
      return;
    }

    const hasPrivate = w.reports.some(onlineOnly);
    const live = resolve(w.reports, now);
    const durable = hasPrivate ? resolve(w.reports.filter(permitted), now) : live;
    const window = timing(f, durable, now);
    let send: ReturnType<typeof changes> | undefined;
    if (window.started && !window.overdue && live) {
      const prefs = settings();
      if (hasPrivate) {
        // Derive an ephemeral comparison from the previous valid screen. No
        // private gate, ETA or milestone goes into the durable dedup ledger.
        const transient = { ...w.seen };
        const prior = resolve(previous, now);
        if (prior) changes(transient, f, prior, prefs);
        send = changes(transient, f, live, prefs);
      }
      if (durable) {
        const changed = changes(w.seen, f, durable, prefs);
        if (!hasPrivate) send = changed;
        // A private disagreement may veto confirmation, but cannot supply a
        // permanent arrival in its own right.
        const next = outcome(durable, now);
        if (next) store.setOutcome(f.id, live.status === 'uncertain' ? 'review' : next);
      }
    }
    if (dirty) persist(w);
    const token = send?.trip && !f.hidden ? store.links.token(f.tripId ?? f.id) : undefined;
    if (send?.owner || token) return { id: f.id, owner: send?.owner, token, uncertain: live?.status === 'uncertain' };
  }

  return {
    watch,
    current,
    apply,
    prune,
    reports,
    clear() {
      watches.clear();
      db.run('DELETE FROM monitor_legs WHERE account = ?', [account]);
    },
  };
}
