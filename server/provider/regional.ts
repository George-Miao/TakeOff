import type { Database } from 'bun:sqlite';
import { airport, localParts } from '../../shared/airports';
import type { Flight, Report, Status } from '../../shared/model';
import { avinor, avinorAirports } from './avinor';
import { faa } from './faa';
import { FeedError, interval, minute, numberOf, type Board, type Leg, type Source } from './feeds';
import { odpt } from './odpt';
import { taoyuan } from './taoyuan';
import { createMeter, variFlight } from './variflight';

export interface Regional {
  refresh(f: Flight, current?: Report): Promise<Report[]>;
  usage(): { china: boolean; chinaCalls: number; japan: boolean };
}

interface Options {
  odptKey?: string;
  variFlightKey?: string;
  request?: (url: string, init: RequestInit) => Promise<Response>;
  now?: () => number;
}

const progress: Record<Status, number> = {
  unknown: 0,
  scheduled: 1,
  delayed: 2,
  boarding: 3,
  departed: 4,
  airborne: 5,
  landed: 6,
  arrived: 7,
  uncertain: 8,
  diverted: 9,
  canceled: 10,
};

// A domestic leg may match both boards. Keep the gate and belt on their respective ends,
// and never let a scheduled arrival overwrite a confirmed departure.
function combine(departure: Report, arrival: Report) {
  const result = { ...departure, ...arrival };
  if (departure.validUntil < arrival.validUntil) result.validUntil = departure.validUntil;
  if (departure.at > arrival.at) result.at = departure.at;
  if (departure.fetched > arrival.fetched) result.fetched = departure.fetched;
  if (progress[departure.status ?? 'unknown'] > progress[arrival.status ?? 'unknown'])
    result.status = departure.status;
  if (result.status === 'canceled' && (result.actualDeparture || result.actualArrival))
    result.status = 'uncertain';
  if (result.source === 'ODPT' && departure.at !== arrival.at) {
    result.context = `ODPT departure generated ${departure.at}; arrival generated ${arrival.at}.`;
  }
  return result;
}

function needsFallback(current: Report | undefined, now: number) {
  if (
    !current ||
    current.source === 'FAA' ||
    !(Date.parse(current.validUntil) > now) ||
    !(Date.parse(current.at) > now - interval.VariFlight)
  )
    return true;
  return (
    (!current.status || current.status === 'unknown' || current.status === 'uncertain') &&
    !(
      current.departure ||
      current.arrival ||
      current.actualDeparture ||
      current.actualArrival ||
      current.takeoff ||
      current.landing ||
      current.gate ||
      current.arrivalGate ||
      current.belt
    )
  );
}

export function createRegional(
  db: Database,
  options: Options = {
    odptKey: process.env.ODPT_KEY,
    variFlightKey: process.env.VARIFLIGHT_KEY,
  },
): Regional {
  const { now = Date.now, request = fetch } = options;
  const japan = options.odptKey?.trim();
  const china = options.variFlightKey?.trim();
  const meter = createMeter(db);
  const boards = new Map<string, { until: number; pending: Promise<Board | undefined> }>();

  async function download(url: string, init?: RequestInit) {
    const response = await request(url, { ...init, signal: AbortSignal.timeout(8_000), redirect: 'error' });
    if (!response.ok) {
      await response.body?.cancel();
      throw new FeedError(`HTTP ${response.status}`);
    }
    const text = /charset\s*=\s*"?big5/i.test(response.headers.get('content-type') ?? '')
      ? new TextDecoder('big5').decode(await response.arrayBuffer())
      : await response.text();
    return { text, fetched: now() };
  }

  // Share in-flight work and empty/error snapshots too. A failed board must not cause
  // a burst of parallel retries when several itineraries use the same airport.
  function cached(source: Source, identity: string, load: () => Promise<Board | undefined>) {
    const key = `${source}:${identity}`;
    const start = now();
    const existing = boards.get(key);
    if (existing && existing.until > start) return existing.pending;
    const entry = { until: Infinity, pending: load() };
    boards.set(key, entry);
    function expire(board?: Board) {
      entry.until = start + (board?.refreshMs ?? interval[source]);
      setTimeout(
        () => {
          if (boards.get(key) === entry) boards.delete(key);
        },
        Math.max(0, entry.until - now()),
      ).unref();
    }
    entry.pending.then(expire, () => expire());
    return entry.pending;
  }

  async function refresh(f: Flight, current?: Report): Promise<Report[]> {
    if (f.outcome !== 'planned') return [];
    const origin = airport(f.from);
    const destination = airport(f.to);
    const from = origin?.code ?? f.from;
    const to = destination?.code ?? f.to;
    if (from === to || (f.departure && localParts(f.departure, from).date !== f.date)) return [];
    const time = now();
    const instant = new Date(time).toISOString();
    const dep = f.departure ? Date.parse(f.departure) : undefined;
    const arr = f.arrival ? Date.parse(f.arrival) : undefined;
    const departureToday = localParts(instant, from).date === f.date;
    const arrivalToday = !!f.arrival && localParts(instant, to).date === localParts(f.arrival, to).date;
    const numbers = [numberOf(f.operatingNumber), numberOf(f.number)].filter((n): n is string => !!n);
    const leg: Leg = { from, to, numbers, date: f.date, departure: f.departure, arrival: f.arrival };
    const jobs: { source: Source; result: Promise<Report | undefined> }[] = [];
    function query(source: Source, key: string, load: () => Promise<Board | undefined>) {
      jobs.push({ source, result: cached(source, key, load).then((board) => board?.lookup(leg)) });
    }

    const hour = 60 * minute;
    const touchesUS = [origin, destination].some(
      (place) => place && ['US', 'PR', 'VI', 'AS', 'GU', 'MP'].includes(place.country),
    );
    if (
      touchesUS &&
      (dep === undefined ? departureToday : dep <= time + 12 * hour && (arr ?? dep + 24 * hour) >= time - 4 * hour)
    ) {
      query('FAA', 'national', () => faa(download));
    }
    if (numbers.length) {
      const carrier = numbers.find((n) => /^(?:NH|JL)\d/.test(n));
      for (const arrival of [false, true]) {
        const code = arrival ? to : from;
        const scheduled = arrival ? arr : dep;
        const today = arrival ? arrivalToday : departureToday;
        if (arrival && scheduled === undefined) continue;
        const inWindow =
          scheduled === undefined ? today : scheduled > time - 6 * hour && scheduled < time + 12 * hour;
        if (inWindow && Object.hasOwn(avinorAirports, code)) {
          query('Avinor', code, () => avinor(download, code));
        }
        if (code === 'TPE' && (today || inWindow)) {
          query('TPE', code, () => taoyuan(download));
        }
        if (japan && carrier && today && (arrival ? destination : origin)) {
          const operator = carrier.startsWith('NH') ? 'ANA' : 'JAL';
          const event = arrival ? 'Arrival' : 'Departure';
          query('ODPT', `${operator}:${event}`, () => odpt(download, japan, operator, event));
        }
      }
      const mainland = origin?.country === 'CN' || destination?.country === 'CN';
      const nearDeparture = dep === undefined ? departureToday : dep <= time + 3 * hour && dep > time - hour;
      const nearArrival = arr !== undefined && Math.abs(arr - time) < hour;
      const fnum = numbers.find((n) => /\d$/.test(n));
      if (
        china &&
        mainland &&
        fnum &&
        /^[A-Z]{3}$/.test(from) &&
        /^[A-Z]{3}$/.test(to) &&
        (nearDeparture || nearArrival) &&
        needsFallback(current, time)
      ) {
        const identity = `${fnum}:${f.date}:${from}:${to}`;
        query('VariFlight', identity, async () => {
          if (!meter.claim(now(), identity)) return;
          return variFlight(download, china, fnum, leg);
        });
      }
    }

    const results = await Promise.allSettled(jobs.map((job) => job.result));
    const reports: Report[] = [];
    const failures: string[] = [];
    for (const [i, result] of results.entries()) {
      if (result.status === 'rejected') {
        const error = result.reason;
        const message =
          error instanceof FeedError
            ? error.message
            : error?.name === 'TimeoutError' || error?.name === 'AbortError'
              ? 'Request timed out'
              : 'Could not read feed';
        failures.push(`${jobs[i].source}: ${message}`);
        continue;
      }
      const report = result.value;
      if (!report || Date.parse(report.validUntil) <= now() || Date.parse(report.at) > now() + minute) continue;
      if (
        !(
          report.status ||
          report.gate ||
          report.terminal ||
          report.arrivalGate ||
          report.arrivalTerminal ||
          report.belt ||
          report.departure ||
          report.arrival ||
          report.takeoff ||
          report.landing ||
          report.context ||
          report.registration ||
          report.aircraft
        )
      )
        continue;
      const index = reports.findIndex((other) => other.source === report.source);
      if (index === -1) reports.push(report);
      else reports[index] = combine(reports[index], report);
    }
    if (failures.length) {
      const message = failures.join('; ');
      if (!reports.length) throw new Error(message);
      console.warn(message);
    }
    return reports;
  }

  return {
    refresh,
    usage: () => ({ china: !!china, chinaCalls: meter.used(now()), japan: !!japan }),
  };
}
