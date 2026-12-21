import type { Database } from 'bun:sqlite';
import type { Flight, Report } from '../../../shared/model';
import { smallBody } from './archive';
import { callsign, tail } from './match';
import { coordinates, day, km, minute, route, type Fix } from '../../tracks/paths';

export interface Aircraft {
  hex: string;
  callSign: string;
  registration?: string;
}
interface Target {
  hex?: string;
  registration?: string;
  callSign: string;
  start: number;
  end: number;
}

// A missing observation is not evidence of a landing. Status comes exclusively
// from the monitoring feeds; the tracker never changes a flight's outcome.
export function target(f: Flight, reports: Report[], now: number): Target | string | undefined {
  if (f.outcome !== 'planned' || f.landing || f.actualArrival) return;
  const current = reports.filter((r) => Date.parse(r.validUntil) > now && Date.parse(r.at) <= now + minute);
  if (
    current.some(
      (r) =>
        r.landing ||
        r.actualArrival ||
        r.status === 'landed' ||
        r.status === 'arrived' ||
        r.status === 'canceled' ||
        r.status === 'uncertain',
    )
  )
    return;
  const flight = current.find(
    (r) => r.takeoff || r.actualDeparture || r.status === 'airborne' || r.status === 'departed',
  );
  const start = Date.parse(
    flight?.takeoff ??
      f.takeoff ??
      flight?.actualDeparture ??
      f.actualDeparture ??
      current.find((r) => r.departure)?.departure ??
      f.scheduledTakeoff ??
      f.departure ??
      '',
  );
  const eta = Date.parse(current.find((r) => r.arrival)?.arrival ?? f.scheduledLanding ?? f.arrival ?? '');
  const end = Math.min(start + day, eta > start ? eta + 120 * minute : start + day);
  if (!(now >= start && now < end)) return;
  if (!route(f)) return 'Recording requires coordinates for both airports.';
  const registrations = new Map<string, string>();
  const modes = new Set<string>();
  const signs = new Set<string>();
  for (const reg of [f.registration, ...current.map((r) => r.registration)]) {
    const id = tail(reg);
    if (id) registrations.set(id.replaceAll('-', ''), id);
  }
  for (const report of current) {
    const hex = report.hex?.trim().toLowerCase();
    if (hex && /^[a-f0-9]{6}$/.test(hex)) modes.add(hex);
    const sign = callsign(report.callSign);
    if (sign) signs.add(sign);
  }
  if (registrations.size > 1 || modes.size > 1 || signs.size > 1)
    return 'Aircraft details disagree. Recording paused.';
  const registration = registrations.values().next().value,
    hex = modes.values().next().value;
  const callSign = signs.values().next().value;
  if (!callSign || !(hex || registration)) return 'Waiting for a confirmed aircraft and ATC callsign.';
  return { registration, hex, callSign, start, end };
}

export function position(f: Flight, query: Target, body: unknown, now: number, last?: Fix, aircraft?: Aircraft) {
  if (
    !body ||
    typeof body !== 'object' ||
    !('now' in body) ||
    typeof body.now !== 'number' ||
    !('ac' in body) ||
    !Array.isArray(body.ac) ||
    body.ac.length !== 1 ||
    body.now > now + 5000
  )
    return;
  const ac = body.ac[0];
  if (
    !ac ||
    typeof ac.hex !== 'string' ||
    !/^[a-f\d]{6}$/i.test(ac.hex) ||
    !coordinates(ac.lat, ac.lon) ||
    ac.alt_baro === 'ground' ||
    typeof ac.seen_pos !== 'number' ||
    !(ac.seen_pos >= 0 && ac.seen_pos <= 60)
  )
    return;
  const hex = ac.hex.toLowerCase(),
    callSign = callsign(ac.flight),
    registration = tail(ac.r);
  if (
    query.callSign !== callSign ||
    (query.hex && query.hex !== hex) ||
    (query.registration && query.registration.replaceAll('-', '') !== registration?.replaceAll('-', ''))
  )
    return;
  if (
    aircraft &&
    (aircraft.hex !== hex ||
      aircraft.callSign !== callSign ||
      (aircraft.registration && registration && aircraft.registration !== registration))
  )
    return;
  const time = Math.round(body.now - ac.seen_pos * 1000);
  if (!(time >= now - minute && time <= now + 5000 && time >= query.start && time <= query.end)) return;
  const fix: Fix = [ac.lat, ac.lon, time];
  if (last && (time <= last[2] || km(last, fix) > ((time - last[2]) * 1500) / 3_600_000 + 1)) return;
  const leg = route(f);
  if (
    !leg ||
    km(leg.from, fix) > ((time - query.start) * 1500) / 3_600_000 + 50 ||
    km(leg.from, fix) + km(fix, leg.to) > leg.direct * 1.5 + 150
  )
    return;
  return { fix, aircraft: { hex, callSign, registration: registration ?? aircraft?.registration } };
}

export function initPositionBudget(db: Database) {
  db.run(`CREATE TABLE IF NOT EXISTS track_calls (
    account TEXT NOT NULL, at INTEGER NOT NULL, flight TEXT NOT NULL, blocked INTEGER NOT NULL
  )`);
}

export function createPositionBudget(db: Database, account: string) {
  initPositionBudget(db);
  // Only the five-minute sampling interval belongs to a particular leg.
  // The rolling allowance and Retry-After are shared by the entire IP.
  const reserve = db.transaction((id: string, now: number) => {
    db.query('DELETE FROM track_calls WHERE at <= ? AND blocked <= ?').run(now - day, now);
    const usage = db
      .query<{ used: number; first: number; blocked: number; last: number | null }, [string, string]>(`
        SELECT count(*) used, min(at) first, max(blocked) blocked,
               max(CASE WHEN account = ? AND flight = ? THEN at END) last
        FROM track_calls
      `)
      .get(account, id)!;
    if (usage.last != null && now - usage.last < 5 * minute) return;
    const resume = Math.max(usage.blocked ?? 0, usage.used >= 500 ? usage.first + day : 0);
    if (resume > now)
      return `Position quota reached. Next check after ${new Date(resume).toISOString().slice(0, 16).replace('T', ' ')} UTC.`;
    db.query('INSERT INTO track_calls VALUES (?, ?, ?, 0)').run(account, now, id);
    return true;
  });
  function limited(id: string, at: number, retry: string | null, now: number) {
    const value = retry?.trim() ?? '';
    const until = /^\d+$/.test(value) ? now + Number(value) * 1000 : Date.parse(value);
    const blocked = Number.isFinite(until) && until > now && until < 8.64e15 ? Math.ceil(until) : now + day;
    db.query('UPDATE track_calls SET blocked = ? WHERE account = ? AND at = ? AND flight = ?')
      .run(blocked, account, at, id);
  }
  return { reserve, limited };
}

export function createPositions(db: Database, account: string) {
  const { reserve, limited } = createPositionBudget(db, account);
  return async (signal: AbortSignal, f: Flight, query: Target, last?: Fix, aircraft?: Aircraft) => {
    const now = Date.now();
    const permission = reserve(f.id, now);
    if (permission !== true) return permission;
    const path = query.hex ? `hex/${query.hex}` : `reg/${query.registration}`;
    const unavailable = 'No fresh, unambiguous position. Coverage may be intermittent.';
    let response: Response;
    let doc: unknown;
    try {
      response = await fetch(`https://api.adsb.lol/v2/${path}`, {
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
      });
      if (response.ok) doc = JSON.parse(await smallBody(response));
      else await response.body?.cancel();
    } catch {
      return 'Position service unavailable. The host will check again.';
    }
    if (response.status === 429) {
      limited(f.id, now, response.headers.get('Retry-After'), Date.now());
      return 'Position feed rate limited. Recording will resume after the provider’s cooldown.';
    }
    return position(f, query, doc, Date.now(), last, aircraft) ?? unavailable;
  };
}
