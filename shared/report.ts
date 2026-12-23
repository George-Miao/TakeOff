import { distanceKm } from './airports';
import { start } from './journeys';
import type { Flight } from './model';
import { flightTimes, knownName, minutesBetween } from './stats';

export type Measure = 'flights' | 'km' | 'minutes';
export type Metric = Measure | 'delays';
export type ActivityYear = Totals & { year: string; months: Totals[] };
type RecordValue = { title: string; metric: Measure; value: number };
export type RecordEntry = RecordValue & { flights: Flight[] };
export type PublicRecord = RecordValue & { route?: Pick<Flight, 'from' | 'to'> };
export type Totals = {
  flights: number;
  km: number;
  located: number;
  minutes: number;
  timed: number;
  delays: number;
  measured: number;
};
export type Ranked = Totals & { name: string; aircraft?: string };
type RecordFlight = { flight: Flight; value: number };
// The first and last bins catch all arrivals outside [-30, 60) minutes.
export const arrivalScale = { step: 5, zero: 7, hour: 19 } as const;
const fields = ['airline', 'aircraft', 'registration'] as const;
export type Group = typeof fields[number];

export interface FlightReport<Entry = RecordEntry | PublicRecord> {
  activity: ActivityYear[];
  arrivals: { histogram: number[]; early: number; overHour: number; recovered: number; departures: number };
  rankings: { airline: Ranked[]; aircraft: Ranked[]; registration?: Ranked[] };
  records: Entry[];
}

function emptyTotals(): Totals {
  return { flights: 0, km: 0, located: 0, minutes: 0, timed: 0, delays: 0, measured: 0 };
}

export function coverage(row: Totals, metric: Metric) {
  switch (metric) {
    case 'flights': return row.flights;
    case 'km': return row.located;
    case 'minutes': return row.timed;
    case 'delays': return row.measured;
  }
}

function add(row: Totals, km?: number, minutes?: number, delay?: number) {
  row.flights++;
  if (km !== undefined) {
    row.km += km;
    row.located++;
  }
  if (minutes !== undefined) {
    row.minutes += minutes;
    row.timed++;
  }
  if (delay !== undefined) {
    row.measured++;
    if (delay >= 15) row.delays++;
  }
}

// A pre-filtered period can reuse the lifetime calendar. Records still contain private flights.
export function flightReport(
  flights: Flight[],
  year: string | undefined,
  rankName: (flight: Flight, group: Group) => string | undefined = (flight, group) => flight[group],
): FlightReport<RecordEntry> {
  const calendar = year && new Map<string, ActivityYear>();
  const rankings: Record<Group, Map<string, Ranked>> = {
    airline: new Map(), aircraft: new Map(), registration: new Map(),
  };
  const days = new Map<string, number>();
  let busiest = '';
  let peak = 1;
  let longest: RecordFlight | undefined;
  let shortest: RecordFlight | undefined;
  let aloft: RecordFlight | undefined;
  let worst: RecordFlight | undefined;
  const histogram = Array<number>(arrivalScale.hour + 1).fill(0);
  let early = 0;
  let recovered = 0;
  let departures = 0;

  for (const flight of flights) {
    if (flight.outcome !== 'flown') continue;
    const serviceYear = year && flight.date.slice(0, 4);
    const selected = !year || year === 'all' || year === serviceYear;
    if (!selected && Number(serviceYear) !== Number(year) - 1) continue;
    const km = distanceKm(flight.from, flight.divertedTo ?? flight.to);
    const { minutes, delay, airborne } = flightTimes(flight);
    if (calendar && serviceYear) {
      let row = calendar.get(serviceYear);
      if (!row) {
        row = { ...emptyTotals(), year: serviceYear, months: Array.from({ length: 12 }, emptyTotals) };
        calendar.set(serviceYear, row);
      }
      add(row, km, minutes, delay);
      add(row.months[Number(flight.date.slice(5, 7)) - 1], km, minutes, delay);
    }
    if (!selected) continue;

    for (const key of fields) {
      const name = rankName(flight, key);
      const id = knownName(name);
      if (!name || !id) continue;
      const rows = rankings[key];
      let group = rows.get(id);
      if (!group) {
        group = { name, ...emptyTotals() };
        if (key === 'registration') group.aircraft = flight.aircraft;
        rows.set(id, group);
      }
      add(group, km, minutes, delay);
    }

    const visits = (days.get(flight.date) ?? 0) + 1;
    days.set(flight.date, visits);
    if (visits > peak || (visits === peak && flight.date < busiest)) {
      peak = visits;
      busiest = flight.date;
    }
    if (km !== undefined) {
      if (!longest || km > longest.value) longest = { flight, value: km };
      if (!shortest || km < shortest.value) shortest = { flight, value: km };
    }
    if (airborne !== undefined && (!aloft || airborne > aloft.value)) aloft = { flight, value: airborne };
    if (delay === undefined) continue;
    const bin = arrivalScale.zero + Math.floor(delay / arrivalScale.step);
    histogram[Math.max(0, Math.min(arrivalScale.hour, bin))]++;
    if (delay < 0) early++;
    if (delay >= 15 && (!worst || delay > worst.value)) worst = { flight, value: delay };
    const departure = minutesBetween(flight.departure, flight.actualDeparture)
      ?? minutesBetween(flight.scheduledTakeoff, flight.takeoff);
    if (departure !== undefined) {
      departures++;
      if (departure >= 15 && delay < 15) recovered++;
    }
  }

  const records: RecordEntry[] = [];
  function record(title: string, metric: Measure, { value, flight }: RecordFlight) {
    records.push({ title, metric, value, flights: [flight] });
  }
  if (longest) record('Longest flight', 'km', longest);
  if (shortest && shortest.value !== longest?.value) record('Shortest flight', 'km', shortest);
  if (aloft) record('Longest time aloft', 'minutes', aloft);
  if (worst) record('Longest delay', 'minutes', worst);
  if (busiest) {
    const legs = flights.filter((f) => f.outcome === 'flown' && f.date === busiest).sort((a, b) => start(a) - start(b));
    records.push({ title: 'Busiest day', metric: 'flights', value: legs.length, flights: legs });
  }
  return {
    activity: calendar ? [...calendar.values()].sort((a, b) => b.year.localeCompare(a.year)) : [],
    arrivals: { histogram, early, overHour: histogram[arrivalScale.hour], recovered, departures },
    rankings: {
      airline: [...rankings.airline.values()],
      aircraft: [...rankings.aircraft.values()],
      registration: [...rankings.registration.values()],
    },
    records,
  };
}
