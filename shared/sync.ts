import { z } from 'zod';
import { flightSchema, type Flight } from './model';

export const maxEdits = 64;
export const maxPage = 256;
export const maxBytes = 1024 * 1024;

// ISO fractional seconds otherwise have no length limit. With the model's other
// string limits even a fully escaped edit (two versions) fits in one batch.
const times = [
  'departure',
  'arrival',
  'actualDeparture',
  'actualArrival',
  'takeoff',
  'landing',
  'scheduledTakeoff',
  'scheduledLanding',
] as const;
export const syncedFlight = flightSchema
  .strict()
  .refine((flight) => times.every((key) => (flight[key]?.length ?? 0) <= 64), 'Invalid timestamp precision');

const editSchema = z
  .strictObject({ id: z.uuid(), base: syncedFlight.optional(), mine: syncedFlight.optional() })
  .refine(
    ({ id, base, mine }) => (base || mine) && (!base || base.id === id) && (!mine || mine.id === id),
    'Expected a flight and matching edit ID',
  );
const rowSchema = z
  .strictObject({ id: z.uuid(), flight: syncedFlight.optional() })
  .refine((row) => !row.flight || row.flight.id === row.id, 'Expected a matching flight ID');

function uniqueIds(rows: { id: string }[]) {
  return new Set(rows.map((row) => row.id)).size === rows.length;
}

export const editsSchema = z.array(editSchema).min(1).refine(uniqueIds, 'Duplicate edit');

export const requestSchema = z
  .strictObject({
    generation: z.uuid().optional(),
    cursor: z.int().nonnegative(),
    batch: z
      .strictObject({
        device: z.uuid(),
        sequence: z.int().positive(),
        edits: editsSchema.max(maxEdits),
      })
      .optional(),
  })
  .refine((req) => req.generation || (!req.batch && !req.cursor), 'Fetch the current generation before writing');

const responseSchema = z.strictObject({
  generation: z.uuid(),
  cursor: z.int().nonnegative(),
  more: z.boolean(),
  rows: z
    .array(rowSchema)
    .max(maxPage + maxEdits)
    .refine(uniqueIds, 'Duplicate flight'),
  accepted: z.array(z.boolean()).max(maxEdits),
});

export type SyncRequest = z.infer<typeof requestSchema>;
export type SyncResponse = z.infer<typeof responseSchema>;
export type Edit = z.infer<typeof editSchema>;
export type Remote = z.infer<typeof rowSchema>;

export function readReply(request: SyncRequest, input: unknown): SyncResponse {
  const reply = responseSchema.parse(input);
  const sameGeneration = request.generation === reply.generation;
  const edits = sameGeneration && request.batch?.edits;
  const cursor = sameGeneration ? request.cursor : 0;
  if (
    reply.cursor < cursor ||
    (reply.more && reply.cursor === cursor) ||
    reply.accepted.length !== (edits ? edits.length : 0)
  ) {
    throw new Error('Incomplete sync reply');
  }
  if (edits) {
    const ids = new Set(reply.rows.map((row) => row.id));
    if (edits.some((edit) => !ids.has(edit.id))) throw new Error('Missing edit result');
  }
  return reply;
}

export type Conflict = { id: string; mine?: Flight; server?: Flight; fields: string[] };
const keys = flightSchema.keyof().options;

export function sameFlight(a?: Flight, b?: Flight): boolean {
  return a === b || (!!a && !!b && keys.every((key) => a[key] === b[key]));
}

function assign<K extends keyof Flight>(flight: Flight, key: K, value: Flight[K]) {
  if (value === undefined) delete flight[key];
  else flight[key] = value;
}

// Return both possible resolutions, not two raw snapshots: choosing either
// side of a conflict must preserve changes to all uncontested fields.
export function mergeFlight(base?: Flight, mine?: Flight, server?: Flight, keep: string[] = []) {
  const fields: string[] = [];
  if (sameFlight(mine, server)) return { mine: server, server, fields };
  if (!keep.length) {
    if (sameFlight(base, mine)) return { mine: server, server, fields };
    if (sameFlight(base, server)) return { mine, server: mine, fields };
  }
  if (keep.includes('restore')) return { mine, server, fields: ['restore'] };
  if (!mine || !server) return { mine, server, fields: ['deletion'] };
  if (!base || keep.includes('creation') || keep.includes('deletion')) {
    return { mine, server, fields: ['creation'] };
  }

  let left = mine;
  let right = server;
  for (const key of keys) {
    if (mine[key] === server[key]) continue;
    if (keep.includes(key) || (mine[key] !== base[key] && server[key] !== base[key])) {
      fields.push(key);
    } else if (mine[key] === base[key]) {
      if (left === mine) left = { ...mine };
      assign(left, key, server[key]);
    } else {
      if (right === server) right = { ...server };
      assign(right, key, mine[key]);
    }
  }
  return { mine: left, server: right, fields };
}

// The server snapshot is the base for the next write, distinct from both
// alternatives shown during review. A queued deletion has no `mine` value.
export interface LocalRow {
  id: string;
  state: 'clean' | 'queued' | 'conflict' | 'restoring';
  mine?: Flight;
  server?: Flight;
  conflict?: Conflict;
}

function localRow(
  id: string,
  mine?: Flight,
  server?: Flight,
  keep: string[] = [],
  sending = false,
): LocalRow | undefined {
  if (keep.length) {
    const choices = mergeFlight(server, mine, server, keep);
    if (choices.fields.length) return { id, state: 'conflict', mine, server, conflict: { id, ...choices } };
  }
  if (!sending && sameFlight(mine, server)) {
    return server ? { id, state: 'clean', mine: server, server } : undefined;
  }
  return { id, state: 'queued', mine, server };
}

// The edit base is the view the caller saw. A different tab or an in-flight
// pull can have changed the actual IndexedDB row since that render.
export function stage(current: LocalRow | undefined, edit: Edit, sending: boolean): LocalRow | undefined {
  const next = mergeFlight(edit.base, edit.mine, current?.mine);
  if (next.fields.length && current && current.state !== 'clean') {
    throw new Error('This flight also changed on this device. Review the latest version before saving.');
  }
  if (current?.state === 'restoring') return { ...current, mine: next.mine };
  return localRow(edit.id, next.mine, current?.server, current?.conflict?.fields ?? next.fields, sending);
}

// An accepted write advances the base to what was SENT, never to what happens
// to be on the device when the response arrives. This includes undo/delete.
export function receive(current: LocalRow | undefined, row: Remote, accepted?: Edit): LocalRow | undefined {
  if (!current || current.state === 'clean') return localRow(row.id, row.flight, row.flight);
  const base = accepted ? accepted.mine : current.server;
  const keep = current.state === 'restoring' ? ['restore'] : current.conflict?.fields;
  const merged = mergeFlight(base, current.mine, row.flight, keep);
  return localRow(row.id, merged.mine, row.flight, merged.fields);
}

export function resolveEdit(
  current: LocalRow | undefined,
  shown: Conflict,
  choice: 'mine' | 'server',
): LocalRow | undefined {
  const latest = current?.conflict;
  if (
    !latest ||
    !sameFlight(shown.mine, latest.mine) ||
    !sameFlight(shown.server, latest.server) ||
    latest.fields.join() !== shown.fields.join()
  ) {
    throw new Error('This conflict has changed. Review the latest versions.');
  }
  return localRow(shown.id, latest[choice], current?.server);
}
