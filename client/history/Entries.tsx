import { useMemo, useState } from 'react';
import { ArrowRight, LockKeyhole, Pencil, Search } from 'lucide-react';
import { airport } from '@shared/airports';
import { start } from '@shared/journeys';
import type { Flight, FlightActions } from '@shared/model';
import { Dropdown } from '@/components/Dropdown';
import { FlightDate, FlightNumber, outcomes, RouteName, StatusBadge } from '@/travel/Itinerary';
import { dateLabel, timing } from '@/travel/timing';

const filters = Object.entries({
  all: 'All entries',
  ...outcomes,
  number: 'No flight number',
  times: 'Missing times',
  airports: 'Unknown airports',
}).map(([value, label]) => ({ value, label }));

function matches(f: Flight, filter: string) {
  switch (filter) {
    case 'all':
      return true;
    case 'number':
      return !f.number.trim();
    case 'times':
      return (
        !(f.departure || f.actualDeparture || f.takeoff || f.scheduledTakeoff) ||
        !(f.arrival || f.actualArrival || f.landing || f.scheduledLanding)
      );
    case 'airports':
      return !airport(f.from) || !airport(f.to) || (!!f.divertedTo && !airport(f.divertedTo));
    default:
      return f.outcome === filter;
  }
}

function words(value: string) {
  const folded = value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  return folded.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function searchText(f: Flight) {
  const fields = [
    f.number,
    f.operatingNumber,
    f.number.replace(/[-\s]/g, ''),
    f.date,
    f.from + f.to,
    f.airline,
    f.aircraft,
    f.registration,
    f.cabin,
    f.seat,
    f.source,
    outcomes[f.outcome],
    f.notes,
  ];
  for (const code of [f.from, f.to, f.divertedTo]) {
    if (!code) continue;
    const place = airport(code);
    fields.push(code, place?.city, place?.name, place?.country);
  }
  return words(fields.join(' '));
}

export function Entries({ flights, inspect, edit }: Pick<FlightActions, 'flights' | 'inspect' | 'edit'>) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const sorted = useMemo(
    () => [...flights].sort((a, b) => b.date.localeCompare(a.date) || start(b) - start(a)),
    [flights],
  );
  const query = words(search);
  const searching = !!query;
  const index = useMemo(() => (searching ? sorted.map(searchText) : undefined), [searching, sorted]);
  const results = useMemo(() => {
    if (!index && filter === 'all') return sorted;
    const terms = query.split(' ');
    return sorted.filter(
      (f, i) => matches(f, filter) && (!index || terms.every((term) => index[i].includes(term))),
    );
  }, [sorted, index, filter, query]);

  return (
    <section className="panel lb-entries" aria-label="Logbook entries">
      <div className="lb-toolbar">
        <div className="lb-entry-heading">
          <h2>Entries</h2>
          <span role="status">
            {results.length === flights.length ? flights.length : `${results.length} of ${flights.length}`}
          </span>
        </div>
        <label className="lb-search">
          <Search size={17} aria-hidden />
          <input
            type="search"
            value={search}
            placeholder="Flight, place, airline or notes"
            aria-label="Search entries"
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <Dropdown className="lb-filter" label="Filter entries" items={filters} value={filter} onChange={setFilter} />
      </div>
      {results.length === 0 ? (
        <div className="lb-no-results">
          <p>No entries match these filters.</p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setSearch('');
              setFilter('all');
            }}
          >
            Clear filters
          </button>
        </div>
      ) : (
        <ul>
          {results.map((f) => {
            const to = f.divertedTo ?? f.to;
            const arrival = f.outcome === 'flown' && f.actualArrival ? timing(f, undefined, 'arrival') : undefined;
            return (
              <li key={f.id}>
                <button className="lb-open" type="button" onClick={() => inspect(f)}>
                  <FlightDate day={f.date} />
                  <span className="lb-entry-route">
                    <RouteName from={f.from} to={to} />
                    <span className="lb-codes">
                      {f.from}
                      <ArrowRight size={14} aria-label="to" role="img" />
                      {to}
                      {f.hidden && <LockKeyhole size={13} aria-label="Private trip" role="img" />}
                    </span>
                  </span>
                  <FlightNumber flight={f} />
                  <span className="lb-outcome">
                    <StatusBadge status={f.outcome} />
                    {arrival?.difference && (
                      <small className="tf-clock" data-change={arrival.trend}>{arrival.difference}</small>
                    )}
                  </span>
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title="Edit flight"
                  onClick={() => edit(f)}
                  aria-label={`Edit ${f.number} ${f.from} to ${to} on ${dateLabel(f.date)}`}
                >
                  <Pencil size={16} aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
