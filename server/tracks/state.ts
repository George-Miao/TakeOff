import { z } from 'zod';
import type { Flight, Track, TrackInfo } from '../../shared/model';
import type { Cursor } from '../provider/adsblol/archive';
import type { Aircraft } from '../provider/adsblol/live';
import { maxDropped, type Matches } from '../provider/adsblol/match';
import { compact, day, itinerary, type Choice } from './paths';

export type Kind = 'owner' | 'archive' | 'live';
export interface RecordData {
  kind: Kind;
  info: TrackInfo;
  aircraft?: Aircraft;
}
export interface Job {
  date: string;
  stage: 'waiting' | 'done' | 'missing' | 'failed';
  attempts: number;
  due: number | null;
  cursor?: Cursor;
  matches: Matches;
}

export function summary(info: TrackInfo) {
  return JSON.stringify({
    ...info,
    track: info.track && compact(info.track),
    candidates: info.candidates?.map((t) => compact(t)),
  });
}

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const stamp = z.int().min(-8.64e15).max(8.64e15);
const fix = z.tuple([latitude, longitude, stamp]);
const point = z.union([fix, z.tuple([latitude, longitude])]);
const track = z.strictObject({
  paths: z.array(z.array(point).min(1).max(300_000)).min(1).max(300_000),
  source: z.enum(['adsb.lol', 'GPX', 'KML']),
  partial: z.boolean(),
  distanceKm: z.number().nonnegative().optional(),
});
const aircraft = z.strictObject({
  hex: z.string().regex(/^[a-f0-9]{6}$/),
  callSign: z.string().regex(/^[A-Z0-9]{2,8}$/),
  registration: z
    .string()
    .regex(/^[A-Z0-9-]{3,12}$/)
    .optional(),
});
const choice = track.extend({
  ...aircraft.partial().shape,
  key: z.uuid(),
  reason: z.string().max(300),
});
const fragment = aircraft.partial({ callSign: true }).extend({
  openStart: z.boolean(),
  openEnd: z.boolean(),
  points: z.array(fix).min(1).max(100_000),
});
const cursor = z.strictObject({
  release: z.string().regex(/^[a-f0-9]{64}$/),
  offset: z.int().nonnegative().multipleOf(512),
  sizes: z.array(z.int().positive()).max(676),
  valid: z.int().nonnegative(),
  corrupt: z.int().nonnegative(),
});
const job = z.strictObject({
  date: z.iso.date(),
  stage: z.enum(['waiting', 'done', 'missing', 'failed']),
  due: stamp.nullable(),
  attempts: z.int().min(0).max(3),
  cursor: cursor.optional(),
  matches: z.strictObject({
    fragments: z.array(fragment).max(16),
    overflow: z.boolean(),
    dropped: z.array(aircraft.shape.hex).max(maxDropped).optional(),
  }),
});
const backup = z.strictObject({
  version: z.literal(1),
  records: z.array(
    z.strictObject({
      id: z.uuid(),
      kind: z.enum(['owner', 'archive', 'live']),
      aircraft: aircraft.optional(),
      info: z.strictObject({
        state: z.enum(['ready', 'recording', 'queued', 'failed', 'missing', 'review']),
        message: z.string().max(600).optional(),
        track: track.optional(),
        candidates: z.array(choice).min(1).max(8).optional(),
      }),
      days: z.array(job).max(4),
    }),
  ),
});

function validTrack(item: Track, live: boolean) {
  let count = 0,
    last = -Infinity;
  for (const path of item.paths) {
    count += path.length;
    if (item.source !== 'adsb.lol') continue;
    for (const p of path) {
      if (p[2] == null || p[2] <= last) return false;
      last = p[2];
    }
  }
  return count <= 300_000 && (live || item.paths.some((p) => p.length > 1));
}

export function restored(input: unknown, flights: Map<string, Flight>) {
  const result = backup.safeParse(input);
  if (!result.success) throw new Error('Invalid track backup.');
  const ids = new Set<string>();
  for (const { id, kind, info, days, aircraft } of result.data.records) {
    const f = flights.get(id);
    const queued = info.state === 'queued',
      failed = info.state === 'failed';
    const live = kind === 'live';
    if (
      !f ||
      ids.has(id) ||
      (kind === 'archive' && f.outcome !== 'flown') ||
      (live && (f.outcome === 'canceled' || f.outcome === 'skipped')) ||
      (queued || failed) !== days.length > 0 ||
      (days.length && kind !== 'archive') ||
      (info.state === 'recording' && !live) ||
      (live && !!aircraft !== !!info.track) ||
      (!live && aircraft) ||
      (live && info.track && info.track.source !== 'adsb.lol') ||
      (info.state === 'ready' && !info.track) ||
      (info.track && info.state !== 'ready' && info.state !== 'recording') ||
      (info.track && !validTrack(info.track, live)) ||
      (info.state === 'review') !== !!info.candidates ||
      (info.candidates &&
        (new Set(info.candidates.map((c) => c.key)).size !== info.candidates.length ||
          !info.candidates.every((c) => validTrack(c, false))))
    )
      throw new Error('Track does not match the restored flights.');
    ids.add(id);
    if (!days.length) continue;
    const plan = itinerary(f);
    if (
      !plan ||
      days.length !== plan.days.length ||
      new Set(days.map((d) => d.date)).size !== days.length ||
      queued !== days.some((d) => d.stage === 'waiting') ||
      (failed && !days.some((d) => d.stage === 'failed'))
    ) {
      throw new Error('Invalid track archive schedule.');
    }
    for (const item of days) {
      if (!plan.days.includes(item.date) || (item.stage === 'waiting') !== (item.due != null))
        throw new Error('Invalid track archive date.');
      const midnight = Date.parse(item.date);
      for (const fragment of item.matches.fragments) {
        let last = -Infinity;
        for (const p of fragment.points) {
          if (p[2] <= last || p[2] < midnight || p[2] >= midnight + day || p[2] < plan.start || p[2] > plan.end) {
            throw new Error('Invalid track checkpoint.');
          }
          last = p[2];
        }
      }
    }
  }
  return result.data.records;
}

export function choose(info: TrackInfo, key: string): TrackInfo {
  const track = info.candidates?.find((c): c is Choice => 'key' in c && c.key === key);
  if (!track || info.state !== 'review') throw new Error('Track choices have changed. Refresh and choose again.');
  const { source, paths, partial, distanceKm } = track;
  return { state: 'ready', track: { source, paths, partial, distanceKm } };
}
