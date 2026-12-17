import type { TrackInfo } from '../../../shared/model';
import { coordinates, day, km, minute, observed, type Choice, type Fix, type Itinerary } from '../../tracks/paths';

export interface Fragment {
  hex: string;
  registration?: string;
  callSign?: string;
  openStart: boolean;
  openEnd: boolean;
  points: Fix[];
}
export interface Matches {
  fragments: Fragment[];
  overflow: boolean;
}

export function tail(value: unknown) {
  if (typeof value !== 'string') return;
  const id = value.trim().toUpperCase();
  return /^[A-Z0-9-]{3,12}$/.test(id) ? id : undefined;
}

export function callsign(value: unknown) {
  if (typeof value !== 'string') return;
  const id = value.trim().toUpperCase();
  return /^[A-Z0-9]{2,8}$/.test(id) ? id : undefined;
}

// readsb offsets are seconds from the file timestamp, not from UTC midnight.
// Only the archive's own UTC day belongs here; adjacent files can overlap.
export function collect(doc: unknown, hex: string, midnight: number, legs: Map<Itinerary, Matches>) {
  if (
    !doc ||
    typeof doc !== 'object' ||
    !('icao' in doc) ||
    typeof doc.icao !== 'string' ||
    doc.icao.toLowerCase() !== hex ||
    !('timestamp' in doc) ||
    typeof doc.timestamp !== 'number' ||
    !Number.isFinite(doc.timestamp) ||
    !('trace' in doc) ||
    !Array.isArray(doc.trace) ||
    doc.trace.length > 100_000
  )
    return false;
  const registration = tail('r' in doc && doc.r);
  const id = registration?.replaceAll('-', '');
  const possible: [Itinerary, Matches][] = [];
  for (const entry of legs) {
    if (!id || !entry[0].registration || entry[0].registration === id) possible.push(entry);
  }
  if (!possible.length) return true;

  let points: Fix[] = [];
  let callSign: string | undefined;
  let openStart = true;
  const finish = (openEnd: boolean) => {
    if (points.length) {
      const fragment: Fragment = { hex, registration, callSign, openStart, openEnd, points };
      for (const [leg, matches] of possible) retain(leg, matches, fragment);
      points = [];
    }
    openStart = false;
    callSign = undefined;
  };
  for (const row of doc.trace) {
    if (!Array.isArray(row) || typeof row[0] !== 'number' || !Number.isFinite(row[0])) continue;
    const stamp = Math.round((doc.timestamp + row[0]) * 1000);
    if (stamp < midnight || stamp >= midnight + day) continue;
    const signal = callsign(row[8]?.flight);
    if (row[3] === 'ground' || row[6] & 2 || (signal && callSign && signal !== callSign)) finish(false);
    if (row[3] === 'ground') continue;
    if (signal) callSign = signal;
    if (!coordinates(row[1], row[2]) || (points.length && stamp <= points[points.length - 1][2])) continue;
    points.push([row[1], row[2], stamp]);
  }
  finish(true);
  return true;
}

function evidence(leg: Itinerary, fragment: Fragment) {
  const first = fragment.points[0],
    last = fragment.points[fragment.points.length - 1];
  if (first[2] < leg.start || last[2] > leg.end) return;
  const startDistance = km(first, leg.from),
    endDistance = km(last, leg.to);
  const near = Math.min(35, Math.max(5, leg.direct / 5));
  const from = startDistance <= near && first[2] <= leg.latest;
  const to = endDistance <= near && (leg.arrival == null || last[2] >= leg.arrival - 120 * minute);
  const registration = !!leg.registration && leg.registration === fragment.registration?.replaceAll('-', '');
  const exact = !!leg.exact && leg.exact === fragment.callSign;
  const suffix = !!leg.suffix && fragment.callSign?.match(/^[A-Z]{3}(\d{1,4}[A-Z]?)$/)?.[1] === leg.suffix;
  if (!from && !to && !registration && !exact) return;
  if (leg.registration && fragment.registration && !registration) return;
  const excess = Math.max(150, leg.direct * 0.4);
  if (
    startDistance + km(first, leg.to) > leg.direct + excess ||
    endDistance + km(last, leg.from) > leg.direct + excess
  )
    return;
  if (leg.direct > 50 && startDistance + endDistance > leg.direct + near) return;
  const rank = (registration ? 12 : 0) + (exact ? 10 : 0) + (from ? 4 : 0) + (to ? 4 : 0) + (suffix ? 1 : 0);
  return { from, to, registration, exact, suffix, rank };
}

// Keep only plausible leg slices. Unidentified half-legs can wait for the
// adjoining UTC day, but can never be accepted as standalone matches.
function retain(leg: Itinerary, matches: Matches, part: Fragment) {
  const proof = evidence(leg, part);
  if (!proof) return;
  const { from, to, registration, exact, suffix } = proof;
  const boundary = leg.days.length > 1 && ((from && part.openEnd) || (to && part.openStart));
  if (!boundary && !(from && to) && !((from || to) && (registration || exact || suffix))) return;
  const fragments = matches.fragments;
  if (fragments.some((f) => f.hex === part.hex && f.points[0][2] === part.points[0][2])) return;
  const at = fragments.findIndex((f) => evidence(leg, f)!.rank < proof.rank);
  if (at === -1) fragments.push(part);
  else fragments.splice(at, 0, part);
  if (fragments.length > 16) {
    fragments.pop();
    matches.overflow = true;
  }
}

function combine(parts: Fragment[]) {
  const flights: Fragment[] = [];
  for (const part of parts.sort((a, b) => a.points[0][2] - b.points[0][2])) {
    const prev = flights.findLast((f) => f.hex === part.hex);
    const before = prev?.points.at(-1);
    const after = part.points[0];
    if (
      prev &&
      before &&
      prev.openEnd &&
      part.openStart &&
      (!part.registration || !prev.registration || part.registration === prev.registration) &&
      (!part.callSign || !prev.callSign || part.callSign === prev.callSign) &&
      Math.floor(before[2] / day) + 1 === Math.floor(after[2] / day) &&
      after[2] - before[2] < 14 * 60 * minute &&
      km(before, after) <= ((after[2] - before[2]) * 1500) / 3_600_000 + 1
    ) {
      prev.openEnd = part.openEnd;
      prev.callSign ??= part.callSign;
      prev.registration ??= part.registration;
      prev.points = prev.points.concat(part.points);
    } else {
      flights.push({ ...part });
    }
  }
  return flights;
}

export function decide(leg: Itinerary, batches: Matches[], incomplete: boolean): TrackInfo {
  const overflow = batches.some((batch) => batch.overflow);
  const choices: { candidate: Choice; rank: number; confident: boolean }[] = [];
  for (const part of combine(batches.flatMap((batch) => batch.fragments))) {
    const proof = evidence(leg, part);
    if (!proof) continue;
    const { from, to, registration, exact, suffix, rank } = proof;
    if (!(from && to) && !((from || to) && (registration || exact || suffix))) continue;
    const track = observed([part.points], 'adsb.lol', leg);
    if (!track.paths.some((path) => path.length > 1 && path.some((p) => km(p, path[0]) > 1))) continue;
    const reason = [
      from && to ? 'Both airports' : from ? 'Origin only' : 'Destination only',
      registration ? 'registration matches' : '',
      exact ? 'callsign matches' : suffix ? 'number suffix only' : '',
      !registration && !exact && !suffix ? 'no aircraft confirmation' : '',
      leg.departure == null ? 'departure time unknown' : '',
    ]
      .filter(Boolean)
      .join(', ');
    const candidate = {
      ...track,
      key: crypto.randomUUID(),
      reason,
      hex: part.hex,
      callSign: part.callSign,
      registration: part.registration,
    };
    const confident =
      from &&
      to &&
      (registration || exact) &&
      leg.departure != null &&
      part.points.length >= 3 &&
      !incomplete &&
      !overflow &&
      km(part.points[0], leg.from) < 25 &&
      km(part.points[part.points.length - 1], leg.to) < 25 &&
      part.points.every(
        (p, index, points) =>
          !index || km(points[index - 1], p) <= ((p[2] - points[index - 1][2]) * 1500) / 3_600_000 + 1,
      );
    choices.push({ candidate, rank, confident });
  }
  if (choices.length === 1 && choices[0].confident) {
    const { source, paths, partial, distanceKm } = choices[0].candidate;
    return { state: 'ready', track: { source, paths, partial, distanceKm } };
  }
  if (choices.length) {
    const candidates = choices
      .sort((a, b) => b.rank - a.rank)
      .slice(0, 8)
      .map((c) => c.candidate);
    const message =
      overflow || choices.length > candidates.length
        ? 'Many possible flights. Showing the strongest matches. Add timing or registration to narrow the search.'
        : incomplete
          ? 'Archive coverage is incomplete. Check these observations.'
          : 'Check the aircraft and times before saving.';
    return { state: 'review', message, candidates };
  }
  return {
    state: 'missing',
    message: incomplete
      ? 'Incomplete archive coverage. No matching path found.'
      : 'No matching flight found in the available archive.',
  };
}
