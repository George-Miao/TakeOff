import { ReactNode, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import type { FlightActions } from '@shared/model';
import { statistics, type Stats } from '@shared/stats';
import { Entries } from '@/history/Entries';
import { Period } from '@/history/Period';
import { Summary } from '@/history/Summary';
import { ownerRoutes } from '@/history/routes';
import '@/history/logbook.css';

type OwnerLogbook = FlightActions & { actions: ReactNode };

export function Logbook(props: OwnerLogbook | { years: Record<string, Stats> }) {
  const [selected, setSelected] = useState('all');
  const flights = 'flights' in props ? props.flights : undefined;
  const shared = 'years' in props ? props.years : undefined;
  const years = useMemo(() => {
    const options = shared
      ? Object.keys(shared).filter((key) => key !== 'all')
      : [...new Set(flights?.map((f) => f.date.slice(0, 4)))];
    return options.sort().reverse();
  }, [flights, shared]);
  const year = years.includes(selected) ? selected : 'all';
  const controls = years.length > 0 && (
    <div className="row sky-actions lb-tools">
      <Period years={years} value={year} onChange={setSelected} />
      {'actions' in props && props.actions}
    </div>
  );
  return (
    <section className="lb map-page" aria-label="Flight statistics">
      <h1 className="visually-hidden">Logbook</h1>
      {'years' in props ? (
        <Summary stats={props.years[year]} routes={props.years[year].routes} controls={controls}>
          <h2>No shared arrivals yet</h2>
        </Summary>
      ) : (
        <OwnerSummary {...props} year={year} controls={controls} />
      )}
    </section>
  );
}

function OwnerSummary({ flights, tracks, edit, inspect, actions, year, controls }: OwnerLogbook & {
  year: string;
  controls: ReactNode;
}) {
  const entries = useMemo(
    () => (year === 'all' ? flights : flights.filter((f) => f.date.startsWith(year))),
    [flights, year],
  );
  const stats = useMemo(() => statistics(entries), [entries]);
  const routes = useMemo(() => ownerRoutes(entries, tracks), [entries, tracks]);
  const measured = useMemo(() => {
    let flights = 0;
    let km = 0;
    for (const entry of entries) {
      const saved = tracks[entry.id];
      if (
        entry.outcome !== 'flown' ||
        saved?.state !== 'ready' ||
        !saved.track ||
        saved.track.partial ||
        saved.track.distanceKm === undefined
      )
        continue;
      km += saved.track.distanceKm;
      flights++;
    }
    return flights ? { flights, km } : undefined;
  }, [entries, tracks]);

  return (
    <Summary
      stats={stats}
      routes={routes}
      measured={measured}
      entries={entries.length > 0 && <Entries flights={entries} inspect={inspect} edit={edit} />}
      controls={controls}
    >
      {entries.length ? (
        <>
          <h2>No arrivals yet</h2>
          <p>Mark a flight as arrived to include it on the globe and in your totals.</p>
        </>
      ) : (
        <>
          <h2>Start your logbook</h2>
          <p>Add a past flight to see your routes and totals.</p>
          <div className="row sky-actions">
            {actions ?? (
              <button type="button" className="btn primary" onClick={() => edit()}>
                <Plus size={17} aria-hidden />
                Add flight
              </button>
            )}
          </div>
        </>
      )}
    </Summary>
  );
}
