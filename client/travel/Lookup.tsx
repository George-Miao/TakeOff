import { type FormEvent, useState } from 'react';
import { ArrowLeftRight, Hash, Pencil, Route, Search as SearchIcon } from 'lucide-react';
import { v4 as uuid } from 'uuid';
import type { Flight, Match, Search } from '@shared/model';
import { api } from '@/utils/api';
import { AirportField } from '@/travel/AirportField';
import { FlightRow } from '@/travel/Board';
import { Button } from '@/components/Button';
import { dateLabel, today, useNow } from '@/travel/timing';

export function manualFlight(date: string, from = '', to = '', number = ''): Flight {
  return { id: uuid(), source: 'manual', date, from, to, number, outcome: 'planned' };
}

export function Lookup({
  online,
  searchEnabled,
  choose,
  hidden,
}: {
  online: boolean;
  searchEnabled: boolean;
  choose: (flight: Flight) => void;
  hidden: boolean;
}) {
  const [route, setRoute] = useState(false);
  const [number, setNumber] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [date, setDate] = useState<string>();
  const [results, setResults] = useState<Map<string, Match[]>>();
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const now = useNow();
  const day = date ?? today(route ? from : '');
  function clear() {
    setResults(undefined);
    setError('');
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (searching || !online || !searchEnabled) return;
    clear();
    if (route && from === to) {
      setError('Choose two different airports for a direct search.');
      return;
    }
    const query: Search = route
      ? { date: day, from, to }
      : { date: day, number: number.replace(/\s+/g, '').toUpperCase() };
    setSearching(true);
    try {
      const days = new Map<string, Match[]>();
      for (const match of await api<Match[]>('/api/search', query)) {
        const date = match.flight.date;
        const matches = days.get(date);
        if (matches) matches.push(match);
        else days.set(date, [match]);
      }
      setResults(days);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Flight lookup failed.');
    } finally {
      setSearching(false);
    }
  }
  function manual() {
    choose(
      manualFlight(
        day || today(from),
        route && /^[A-Z0-9]{3,4}$/.test(from) ? from : '',
        route && /^[A-Z0-9]{3,4}$/.test(to) ? to : '',
        route ? '' : number.trim().toUpperCase(),
      ),
    );
  }
  return (
    <div className="tf-lookup-form" hidden={hidden}>
      <form onSubmit={submit}>
        <fieldset disabled={searching} className="tf-form-reset">
          <div className="tf-modes" role="group" aria-label="How to add a flight">
            <button
              type="button"
              aria-pressed={!route}
              onClick={() => {
                setRoute(false);
                clear();
              }}
            >
              <Hash size={16} aria-hidden />
              Flight number
            </button>
            <button
              type="button"
              aria-pressed={route}
              onClick={() => {
                setRoute(true);
                clear();
              }}
            >
              <Route size={16} aria-hidden />
              Route
            </button>
            <button type="button" onClick={manual}>
              <Pencil size={16} aria-hidden />
              Manual
            </button>
          </div>
          {route ? (
            <div className="tf-pair tf-pair-swap">
              <AirportField
                label="From"
                value={from}
                onChange={(value) => {
                  setFrom(value);
                  clear();
                }}
              />
              <Button
                variant="icon" className="tf-swap"
                aria-label="Swap airports"
                onClick={() => {
                  setFrom(to);
                  setTo(from);
                  clear();
                }}
              >
                <ArrowLeftRight size={18} aria-hidden="true" />
              </Button>
              <AirportField
                label="To"
                value={to}
                onChange={(value) => {
                  setTo(value);
                  clear();
                }}
              />
            </div>
          ) : (
            <label className="field">
              Flight number
              <input
                required
                value={number}
                maxLength={16}
                autoCapitalize="characters"
                autoCorrect="off"
                autoComplete="off"
                placeholder="e.g. BA 117"
                pattern=".*[0-9].*"
                title="Use an airline code and flight number."
                onChange={(event) => {
                  setNumber(event.currentTarget.value.toUpperCase());
                  clear();
                }}
              />
            </label>
          )}
          <label className="field">
            Departure date
            <input
              type="date"
              value={day}
              required
              onChange={(event) => {
                setDate(event.currentTarget.value);
                clear();
              }}
            />
            <small className="muted">
              Local date at departure.{route && ' Direct flights only.'}
            </small>
          </label>
          {online && searchEnabled ? (
            <Button variant="primary" type="submit">
              <SearchIcon size={17} aria-hidden="true" />
              {searching ? 'Searching…' : 'Search flights'}
            </Button>
          ) : online ? (
            <p className="muted">Search needs a server key. See Settings for setup.</p>
          ) : (
            <p className="muted">Search needs a connection. You can still add a flight manually.</p>
          )}
        </fieldset>
      </form>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {results && (
        <div aria-live="polite" className="tf-results">
          {results.size === 0 ? (
            <div className="empty-state">
              <h3>No matching flights</h3>
              <p>Check the departure date or enter the flight yourself.</p>
              <Button onClick={manual}>Add manually</Button>
            </div>
          ) : (
            <>
              <h3>Choose your flight</h3>
              <small className="muted">Times are local to each airport. Review the details before saving.</small>
              {Array.from(results, ([date, matches]) => (
                <section className="tf-day" key={date}>
                  <h3><time dateTime={date}>{dateLabel(date)}</time></h3>
                  {matches.map(({ flight, report }) => (
                    <div className="panel tf-timeline" key={flight.id}>
                      <FlightRow
                        flight={flight}
                        reports={report ? [report] : undefined}
                        now={now}
                        open={() => choose(flight)}
                      />
                    </div>
                  ))}
                </section>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
