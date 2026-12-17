import { airport, toInstant } from '@shared/airports';
import type { Flight } from '@shared/model';
import { parts } from '@/travel/timing';

const labels = {
  departure: 'Departure time',
  arrival: 'Arrival time',
  actualDeparture: 'Actual departure',
  actualArrival: 'Actual arrival',
  scheduledTakeoff: 'Scheduled takeoff',
  takeoff: 'Takeoff',
  scheduledLanding: 'Scheduled landing',
  landing: 'Landing',
};
type Key = keyof typeof labels;
const keys = Object.keys(labels) as Key[];
type Input = { date?: string; time?: string };
export type TimeValues = Partial<Record<Key, Input>>;

function endpoint(key: Key, flight: Flight) {
  switch (key) {
    case 'departure':
    case 'actualDeparture':
    case 'scheduledTakeoff':
    case 'takeoff':
      return flight.from;
    case 'arrival':
    case 'scheduledLanding':
      return flight.to;
    case 'actualArrival':
    case 'landing':
      return flight.divertedTo || flight.to;
  }
}

export function initialTimes(flight: Flight) {
  const fields: TimeValues = {};
  for (const key of keys) {
    const iso = flight[key];
    if (iso) fields[key] = parts(iso, endpoint(key, flight));
  }
  return fields;
}

function dateFor(key: Key, flight: Flight, fields: TimeValues) {
  if (key === 'departure') return flight.date;
  if (key === 'actualArrival' || key === 'scheduledLanding' || key === 'landing') {
    return fields[key]?.date ?? fields.arrival?.date ?? flight.date;
  }
  return fields[key]?.date ?? flight.date;
}

export function instant(key: Key, initial: Flight, flight: Flight, fields: TimeValues) {
  const time = fields[key]?.time;
  const date = dateFor(key, flight, fields);
  const code = endpoint(key, flight);
  if (!date || !time || !code) return;
  const original = initial[key];
  // Keep imported seconds and the original offset through a repeated local hour.
  if (original && code === endpoint(key, initial)) {
    const local = parts(original, code);
    if (local.time === time && (local.date === date || (key === 'departure' && initial.date === date)))
      return original;
  }
  return airport(code) ? toInstant(date, time, code) : `${date}T${time}:00Z`;
}

export function withTimes(initial: Flight, flight: Flight, fields: TimeValues) {
  const result = { ...flight };
  for (const key of keys) {
    const value = instant(key, initial, flight, fields);
    if (fields[key]?.time && !value) {
      throw new Error(
        `${labels[key]} needs a date and an unambiguous local time at ${endpoint(key, flight)}. Check for a daylight saving change.`,
      );
    }
    result[key] = value;
  }
  const ordered: [Key, Key][] = [
    ['departure', 'arrival'],
    ['actualDeparture', 'actualArrival'],
    ['scheduledTakeoff', 'scheduledLanding'],
    ['takeoff', 'landing'],
  ];
  for (const [a, b] of ordered) {
    const from = result[a];
    const to = result[b];
    if (from && to && Date.parse(from) >= Date.parse(to)) {
      throw new Error(
        `${labels[b]} must be after ${labels[a].toLowerCase()}. Check the dates in each airport’s time zone.`,
      );
    }
  }
  return result;
}

export function TimeFields({
  flight,
  fields,
  change,
}: {
  flight: Flight;
  fields: TimeValues;
  change: (fields: TimeValues) => void;
}) {
  function update(key: Key, next: Input) {
    change({ ...fields, [key]: { ...fields[key], ...next } });
  }
  const date = (key: Key) => (
    <input
      aria-label={`${labels[key]} date`}
      type="date"
      value={dateFor(key, flight, fields)}
      onChange={(e) => update(key, { date: e.currentTarget.value })}
    />
  );
  const time = (key: Key) => (
    <input
      aria-label={labels[key]}
      type="time"
      value={fields[key]?.time ?? ''}
      onChange={(e) => update(key, { time: e.currentTarget.value })}
    />
  );
  return (
    <section className="tf-schedule">
      <h3>
        Schedule <small>Optional</small>
      </h3>
      <small className="muted">Use local time at each airport. Leave unknown times blank.</small>
      <div className="tf-event">
        <label className="field">Departure{time('departure')}</label>
        <label className="field">Arrival date{date('arrival')}</label>
        <label className="field">Arrival{time('arrival')}</label>
      </div>
      <details className="tf-more-times">
        <summary>Actual times and runway events</summary>
        {keys.slice(2).map((key) => (
          <div key={key} className="tf-event">
            <span>
              {labels[key]} <small>{endpoint(key, flight)}</small>
            </span>
            {date(key)}
            {time(key)}
          </div>
        ))}
      </details>
    </section>
  );
}
