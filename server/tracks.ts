import type { Database } from 'bun:sqlite';
import { z } from 'zod';
import type { Flight, Report, TrackInfo } from '../shared/model';
import type { Store } from './store';
import { archiveDirectory, parts, scan, type Cursor } from './provider/adsblol/archive';
import { attachment } from './tracks/attachments';
import { createPositions, initPositionBudget, target } from './provider/adsblol/live';
import { decide, reconsider, type Matches } from './provider/adsblol/match';
import {
  day,
  firstArchive,
  itinerary,
  km,
  minute,
  observed,
  route,
  type Fix,
  type Itinerary,
} from './tracks/paths';
import { choose, restored, summary, type Job, type Kind, type RecordData } from './tracks/state';

interface Ref {
  id: string;
  token: string;
  kind: Kind;
  signature: string;
}
interface Task {
  ref: Ref;
  plan: Itinerary;
  job: Job;
  saved?: string;
}
export const action = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('upload'),
    xml: z
      .string()
      .min(1)
      .max(8 * 1024 * 1024),
  }),
  z.strictObject({ action: z.literal('choose'), key: z.uuid() }),
  z.strictObject({ action: z.literal('skip') }),
  z.strictObject({ action: z.literal('retry') }),
]);

// Ignore unrelated edits such as seats, notes or sharing. A changed assignment,
// flight or archive time window must not inherit another leg's observations.
function signature(f: Flight, kind: Kind) {
  return JSON.stringify([
    f.date,
    f.from,
    f.to,
    f.divertedTo,
    f.number,
    f.operatingNumber,
    ...(kind === 'owner' ? [] : [f.registration]),
    ...(kind === 'archive'
      ? [
        f.departure,
        f.arrival,
        f.actualDeparture,
        f.actualArrival,
        f.takeoff,
        f.landing,
        f.scheduledTakeoff,
        f.scheduledLanding,
      ]
      : []),
  ]);
}

export function initTracks(db: Database) {
  initPositionBudget(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS track_paths (
      account TEXT NOT NULL, id TEXT NOT NULL, token TEXT NOT NULL, kind TEXT NOT NULL, signature TEXT NOT NULL,
      summary TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (account, id)
    );
    CREATE TABLE IF NOT EXISTS track_days (
      account TEXT NOT NULL, id TEXT NOT NULL, date TEXT NOT NULL, token TEXT NOT NULL,
      due INTEGER, progress TEXT, job TEXT NOT NULL, PRIMARY KEY (account, id, date)
    );
    CREATE INDEX IF NOT EXISTS track_schedule ON track_days (account, date, due);
  `);
}

// One archive stream and one position poll at a time per host. A slow account
// keeps its place in line without queuing a new copy on every minute tick.
function queue() {
  let tail = Promise.resolve();
  return () => {
    let active: AbortController | undefined;
    return {
      get busy() {
        return !!active;
      },
      cancel() {
        active?.abort();
      },
      async run(work: (signal: AbortSignal) => Promise<void>) {
        if (active) return;
        const controller = new AbortController();
        active = controller;
        const previous = tail;
        const { promise, resolve } = Promise.withResolvers<void>();
        tail = promise;
        try {
          await previous;
          if (!controller.signal.aborted) await work(controller.signal);
        } finally {
          active = undefined;
          resolve();
        }
      },
    };
  };
}

class Host {
  readonly directory = archiveDirectory();
  readonly archives = queue();
  readonly positions = queue();
}
const hosts = new WeakMap<Database, Host>();

export function createTracker(
  db: Database,
  store: Store,
  reports: (() => Record<string, Report[]>) | undefined,
  enabled: boolean,
) {
  initTracks(db);
  const { account } = store;
  const disabled = 'Automatic recording and archive downloads are disabled on the host.';
  let host = hosts.get(db);
  if (!host) {
    host = new Host();
    hosts.set(db, host);
  }
  const { directory } = host;
  const archives = host.archives();
  const positions = host.positions();
  const live = enabled && reports ? { reports, poll: createPositions(db, account) } : undefined;
  const tokens = new Set<string>();
  let stopped = false;
  const refs = db.query<Ref, [string]>('SELECT id, token, kind, signature FROM track_paths WHERE account=?');
  const get = db.query<Ref & { data: string }, [string, string]>(
    'SELECT id, token, kind, signature, data FROM track_paths WHERE account=? AND id=?',
  );
  const current = db.query<{ token: string }, [string, string]>(
    'SELECT token FROM track_paths WHERE account=? AND id=?',
  );
  const days = db.query<{ job: string; progress: string | null }, [string, string]>(
    'SELECT job, progress FROM track_days WHERE account=? AND id=? ORDER BY date',
  );
  const dropDays = db.query('DELETE FROM track_days WHERE account=? AND id=?');
  const dropPath = db.query('DELETE FROM track_paths WHERE account=? AND id=?');
  const put = db.query('INSERT OR REPLACE INTO track_paths VALUES (?,?,?,?,?,?,?)');
  const update = db.query('UPDATE track_paths SET summary=?, data=? WHERE account=? AND id=? AND token=?');
  const saveDay = db.query('INSERT OR REPLACE INTO track_days VALUES (?,?,?,?,?,?,?)');
  const saveProgress = db.query('UPDATE track_days SET progress=? WHERE account=? AND id=? AND date=? AND token=?');

  function remove(ref: Ref) {
    dropDays.run(account, ref.id);
    dropPath.run(account, ref.id);
    if (tokens.delete(ref.token) && !tokens.size) archives.cancel();
  }

  function saveJob(ref: Ref, { cursor, ...job }: Job) {
    const progress = cursor ? JSON.stringify(cursor) : null;
    saveDay.run(account, ref.id, job.date, ref.token, job.due, progress, JSON.stringify(job));
  }

  function jobs(id: string): Job[] {
    return days
      .all(account, id)
      .map((row) => ({ ...JSON.parse(row.job), cursor: row.progress ? JSON.parse(row.progress) : undefined }));
  }

  function replace(f: Flight, data: RecordData, work: Job[] = []) {
    const old = current.get(account, f.id);
    if (old) {
      dropDays.run(account, f.id);
      if (tokens.delete(old.token) && !tokens.size) archives.cancel();
    }
    const ref: Ref = { id: f.id, token: crypto.randomUUID(), kind: data.kind, signature: signature(f, data.kind) };
    put.run(account, ref.id, ref.token, ref.kind, ref.signature, summary(data.info), JSON.stringify(data));
    for (const job of work) saveJob(ref, job);
    return ref;
  }

  function publish(ref: Ref, data: RecordData) {
    update.run(summary(data.info), JSON.stringify(data), account, ref.id, ref.token);
  }

  function valid(ref: Ref, f: Flight | undefined): f is Flight {
    if (!f || signature(f, ref.kind) !== ref.signature) return false;
    if (ref.kind === 'archive') return f.outcome === 'flown';
    return ref.kind !== 'live' || !(f.outcome === 'canceled' || f.outcome === 'skipped');
  }

  const reconcile = db.transaction((flights: Map<string, Flight>) => {
    const existing = new Map<string, Ref>();
    for (const ref of refs.all(account)) {
      if (valid(ref, flights.get(ref.id))) existing.set(ref.id, ref);
      else remove(ref);
    }
    return existing;
  });

  function schedule(f: Flight, now: number) {
    const plan = itinerary(f);
    if (!plan || !plan.days.length) {
      const message = !plan
        ? 'Check airports and flight times before searching the archive.'
        : `No archive before ${firstArchive}. Attach a GPX or KML track instead.`;
      return replace(f, { kind: 'archive', info: { state: 'missing', message } });
    }
    const work: Job[] = plan.days.map((date) => ({
      date,
      due: Math.max(now, Date.parse(date) + day + 3 * 60 * minute),
      stage: 'waiting',
      attempts: 0,
      matches: { fragments: [], overflow: false },
    }));
    const message =
      work[0].due! > now ? 'Waiting for the daily UTC archive.' : `Queued for ${plan.days.join(', ')} UTC.`;
    return replace(f, { kind: 'archive', info: { state: 'queued', message } }, work);
  }

  const prepare = db.transaction((flights: Map<string, Flight>, existing: Map<string, Ref>) => {
    for (const f of flights.values()) {
      if (f.outcome !== 'flown') continue;
      const ref = existing.get(f.id);
      if (ref && ref.kind !== 'live') continue;
      if (ref) {
        const record: RecordData = JSON.parse(get.get(account, f.id)!.data);
        const track = record.info.track;
        if (track?.paths.some((path) => path.length > 1 && path.some((p) => km(path[0], p) > 1))) {
          replace(f, {
            kind: 'archive',
            info: { state: 'ready', track: observed(track.paths, 'adsb.lol', route(f)) },
          });
          continue;
        }
      }
      schedule(f, Date.now());
    }
  });

  async function record(flights: Map<string, Flight>, existing: Map<string, Ref>, signal: AbortSignal) {
    if (!live) return;
    const updates = live.reports();
    for (const f of flights.values()) {
      if (f.source === 'flightaware' || (f.outcome !== 'planned' && f.outcome !== 'review')) continue;
      const old = existing.get(f.id);
      if (old && old.kind !== 'live') continue;
      const query = target(f, updates[f.id] ?? [], Date.now());
      if (!old && !query) continue;
      const saved = get.get(account, f.id);
      const currentFlight = store.flight(f.id);
      if (
        old?.token !== saved?.token ||
        !currentFlight ||
        f.source !== currentFlight.source ||
        f.outcome !== currentFlight.outcome ||
        signature(currentFlight, 'archive') !== signature(f, 'archive')
      )
        continue;
      const data: RecordData = saved ? JSON.parse(saved.data) : { kind: 'live', info: { state: 'recording' } };
      const track = data.info.track;
      if (!query) {
        if (!old) continue;
        if (!track) remove(old);
        else if (data.info.state === 'recording') {
          data.info = { state: 'ready', track, message: 'Recording stopped. Last observed positions shown.' };
          publish(old, data);
        }
        continue;
      }
      const ref = old ?? replace(f, data);
      if (typeof query === 'string') {
        if (query !== data.info.message) {
          data.info = { state: track ? 'recording' : 'missing', track, message: query };
          publish(ref, data);
        }
        continue;
      }
      const last = track?.paths.at(-1)?.at(-1);
      const previous: Fix | undefined = last?.[2] != null ? [last[0], last[1], last[2]] : undefined;
      const result = await live.poll(signal, f, query, previous, data.aircraft);
      if (signal.aborted) return;
      const fresh = store.flight(f.id);
      if (
        !result ||
        !valid(ref, fresh) ||
        fresh.source !== f.source ||
        fresh.outcome !== 'planned' ||
        current.get(account, f.id)?.token !== ref.token
      )
        continue;
      const latest = target(fresh, live.reports()[f.id] ?? [], Date.now());
      if (
        !latest ||
        typeof latest === 'string' ||
        latest.hex !== query.hex ||
        latest.registration !== query.registration ||
        latest.callSign !== query.callSign ||
        latest.start !== query.start ||
        latest.end !== query.end
      )
        continue;
      if (typeof result === 'string') {
        data.info = { state: track ? 'recording' : 'missing', message: result, track };
      } else {
        const paths = track?.paths ?? [[]];
        paths[paths.length - 1].push(result.fix);
        const recording = observed(paths, 'adsb.lol');
        data.info = { state: 'recording', track: recording };
        data.aircraft = result.aircraft;
      }
      publish(ref, data);
    }
  }

  // Every checkpoint and final write checks both the current leg and a fresh
  // token. Upload, skip, restore, or delete can supersede an in-flight fetch.
  function prune(batch: Map<Itinerary, Task>, legs: Map<Itinerary, Matches>) {
    for (const [plan, { ref }] of batch) {
      if (valid(ref, store.flight(ref.id)) && current.get(account, ref.id)?.token === ref.token) continue;
      batch.delete(plan);
      legs.delete(plan);
    }
  }

  const checkpoint = db.transaction((batch: Map<Itinerary, Task>, cursor: Cursor) => {
    const payload = JSON.stringify(cursor);
    for (const task of batch.values()) {
      const { ref, job } = task;
      const { overflow, dropped, fragments } = job.matches;
      const key = `${overflow}:${dropped?.length ?? 0}:${fragments.map((f) => f.hex + f.points[0][2]).join(',')}`;
      if (task.saved !== key) {
        saveJob(ref, job);
        task.saved = key;
      } else saveProgress.run(payload, account, ref.id, job.date, ref.token);
      publish(ref, {
        kind: 'archive',
        info: {
          state: 'queued',
          message: `Scanning ${job.date} UTC on the host. ${Math.floor(cursor.offset / 1048576)} MiB processed.`,
        },
      });
    }
  });

  const settle = db.transaction((batch: Map<Itinerary, Task>, status: 'done' | 'absent' | 'error') => {
    const now = Date.now();
    for (const { ref, plan, job } of batch.values()) {
      job.due = null;
      if (status === 'done') job.stage = 'done';
      else if (status === 'absent') {
        if (now < Date.parse(job.date) + 4 * day) job.due = now + 6 * 60 * minute;
        else job.stage = 'missing';
      } else {
        job.attempts++;
        if (job.attempts >= 3) job.stage = 'failed';
        else job.due = now + (job.attempts === 1 ? 10 : 60) * minute;
      }
      saveJob(ref, job);
      const all = jobs(ref.id);
      const remaining = all.filter((j) => j.stage === 'waiting');
      let info: TrackInfo;
      if (remaining.length) {
        const message =
          status === 'error'
            ? `Interrupted while reading ${job.date} UTC. The host will retry.`
            : status === 'absent' && job.due
              ? `Waiting for the ${job.date} UTC archive.`
              : `Checked ${all.length - remaining.length} of ${all.length} UTC days.`;
        info = { state: 'queued', message };
      } else if (all.some((j) => j.stage === 'failed')) {
        info = { state: 'failed', message: 'The archive could not be read. Completed days are saved for retry.' };
      } else {
        const incomplete = all.some((j) => j.stage !== 'done' || !!j.cursor?.corrupt);
        info = decide(
          plan,
          all.map((j) => j.matches),
          incomplete,
        );
        dropDays.run(account, ref.id);
      }
      publish(ref, { kind: 'archive', info });
    }
  });

  const nextDay = db.query<{ date: string }, [string, number]>(`
    SELECT date FROM track_days WHERE account=? AND due <= ? ORDER BY progress IS NULL, date LIMIT 1
  `);

  async function backfill(date: string, signal: AbortSignal) {
    const batch = new Map<Itinerary, Task>();
    const legs = new Map<Itinerary, Matches>();
    const work = db
      .query<Ref & { job: string; progress: string | null }, [string, string, number]>(`
        SELECT p.id, p.token, p.signature, p.kind, d.job, d.progress FROM track_days d
        JOIN track_paths p ON d.account=p.account AND d.id=p.id AND d.token=p.token
        WHERE d.account=? AND d.date=? AND d.due <= ?
      `)
      .all(account, date, Date.now());
    for (const { job: raw, progress, ...ref } of work) {
      const f = store.flight(ref.id);
      if (!valid(ref, f)) continue;
      const plan = itinerary(f);
      if (!plan) continue;
      const job: Job = JSON.parse(raw);
      if (progress) job.cursor = JSON.parse(progress);
      batch.set(plan, { ref, plan, job });
      tokens.add(ref.token);
    }
    if (!batch.size) return;
    try {
      let status: 'done' | 'absent' | 'error' = 'absent';
      try {
        const release = await directory(date, signal);
        if (signal.aborted) return;
        prune(batch, legs);
        if (!batch.size) return;
        if (release) {
          const tasks = [...batch.values()];
          const previous = tasks[0].job.cursor;
          const resume =
            previous?.release === release.release &&
            tasks.every(
              (t) => t.job.cursor?.release === release.release && t.job.cursor.offset === previous.offset,
            );
          const cursor: Cursor =
            previous && resume
              ? previous
              : { release: release.release, offset: 0, valid: 0, corrupt: 0, sizes: [] };
          for (const { plan, job } of tasks) {
            if (!resume) job.matches = { fragments: [], overflow: false };
            job.cursor = cursor;
            legs.set(plan, job.matches);
          }
          const save = () => {
            signal.throwIfAborted();
            prune(batch, legs);
            if (!batch.size) throw new Error('Archive request superseded.');
            checkpoint(batch, cursor);
          };
          save();
          await scan(parts(release.urls, cursor, signal), date, cursor, legs, save);
          status = 'done';
        }
      } catch (error) {
        if (error instanceof Error && error.name === 'SQLiteError') throw error;
        status = 'error';
      }
      if (signal.aborted) return;
      prune(batch, legs);
      settle(batch, status);
    } finally {
      tokens.clear();
    }
  }

  function cancel() {
    positions.cancel();
    archives.cancel();
  }

  async function tick() {
    if (stopped) return;
    const flights = new Map(store.flights().map((f) => [f.id, f]));
    const existing = reconcile(flights);
    if (!enabled || !flights.size) return;
    prepare(flights, existing);
    const next = !archives.busy && nextDay.get(account, Date.now());
    await Promise.all([
      live && positions.run((signal) => record(flights, existing, signal)),
      next && archives.run((signal) => backfill(next.date, signal)),
    ]);
  }

  type Display = TrackInfo & { remoteDisabled?: true };

  function display(f: Flight, info?: Display): Display | undefined {
    if (f.outcome === 'flown' ? enabled : live && f.source !== 'flightaware') return info;
    if (
      (!info && (f.outcome === 'flown' || f.outcome === 'planned')) ||
      info?.state === 'queued' ||
      info?.state === 'recording'
    ) {
      return {
        state: info?.track ? 'ready' : 'missing',
        track: info?.track,
        message: enabled ? 'Live position recording is unavailable for this flight.' : disabled,
        remoteDisabled: true,
      };
    }
    if (info) info.remoteDisabled = true;
    return info;
  }

  const detail = db.query<Ref & { summary: string }, [string, string]>(
    'SELECT id, token, kind, signature, summary FROM track_paths WHERE account=? AND id=?',
  );
  function read(id: string) {
    const f = store.flight(id);
    if (!f) throw new Error('Flight not found.');
    const row = detail.get(account, id);
    return display(f, row && valid(row, f) ? JSON.parse(row.summary) : undefined);
  }

  function list(items = store.flights()): Record<string, TrackInfo> {
    const flights = new Map<string, Flight>();
    for (const flight of items) flights.set(flight.id, flight);
    reconcile(flights);
    const result: Record<string, TrackInfo> = {};
    const summaries = db.query<{ id: string; summary: string }, [string]>(
      'SELECT id, summary FROM track_paths WHERE account=?',
    );
    for (const row of summaries.all(account)) {
      result[row.id] = JSON.parse(row.summary);
    }
    for (const f of flights.values()) {
      const info = display(f, result[f.id]);
      if (info) result[f.id] = info;
    }
    return result;
  }

  const apply = db.transaction((id: string, input: unknown) => {
    const f = store.flight(id);
    if (!f || f.outcome !== 'flown') throw new Error('Mark this flight as arrived and save it first.');
    const request = action.safeParse(input);
    if (!request.success) throw new Error('Invalid track action. Choose a GPX or KML file up to 8 MiB.');
    const body = request.data;
    const previous = get.get(account, id);
    if (body.action === 'upload') {
      replace(f, { kind: 'owner', info: attachment(f, body.xml) });
    } else if (body.action === 'skip') {
      replace(f, {
        kind: 'owner',
        info: { state: 'missing', message: 'Track skipped. Automatic search is paused for this flight.' },
      });
    } else if (body.action === 'choose') {
      if (!previous || !valid(previous, f)) throw new Error('No current track choices. Refresh this flight.');
      const saved: RecordData = JSON.parse(previous.data);
      replace(f, { kind: 'owner', info: choose(saved.info, body.key) });
    } else {
      if (!enabled) throw new Error(disabled);
      if (previous && valid(previous, f) && JSON.parse(previous.data).info.state === 'failed') {
        const work = jobs(id);
        for (const job of work) {
          if (job.stage !== 'failed') continue;
          job.stage = 'waiting';
          job.attempts = 0;
          job.due = Date.now();
          if (!job.cursor?.valid) job.cursor = undefined;
        }
        replace(f, { kind: 'archive', info: { state: 'queued', message: 'Resuming the archive search.' } }, work);
      } else schedule(f, Date.now());
    }
  });

  function backup(flights = store.flights()) {
    reconcile(new Map(flights.map((f) => [f.id, f])));
    const rows = db.query<{ id: string; data: string }, [string]>(
      'SELECT id, data FROM track_paths WHERE account=?',
    ).all(account);
    return {
      version: 1,
      records: rows.map((row) => ({ id: row.id, ...JSON.parse(row.data), days: jobs(row.id) })),
    };
  }

  // Use the full observations, not the sampled offline copy. Leave owner choices
  // and unresolved candidate keys intact, and never requeue an archive download.
  const reviewSaved = db.transaction(() => {
    const reviews = db.query<Ref, [string]>(`
      SELECT id, token, kind, signature FROM track_paths
      WHERE account=? AND kind='archive' AND json_extract(summary, '$.state')='review'
    `);
    for (const ref of reviews.all(account)) {
      const flight = store.flight(ref.id);
      if (!valid(ref, flight)) continue;
      const plan = itinerary(flight);
      if (!plan) continue;
      const saved: RecordData = JSON.parse(get.get(account, ref.id)!.data);
      const info = reconsider(plan, saved.info);
      if (info) publish(ref, { kind: 'archive', info });
    }
  });
  if (enabled) reviewSaved();

  const restore = db.transaction((input: unknown) => {
    const flights = new Map(store.flights().map((f) => [f.id, f]));
    const records = restored(input, flights);
    cancel();
    db.query('DELETE FROM track_days WHERE account=?').run(account);
    db.query('DELETE FROM track_paths WHERE account=?').run(account);
    for (const { id, days, ...data } of records) replace(flights.get(id)!, data, days);
    if (enabled) reviewSaved();
    // The IP's rolling quota belongs to this host and must survive a restore.
  });

  return {
    tick,
    stop() {
      stopped = true;
      cancel();
    },
    list,
    read,
    async change(id: string, input: unknown) {
      apply(id, input);
    },
    backup,
    restore,
  };
}
