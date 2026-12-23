import { ReactNode, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import type { PublicYears } from '@shared/http';
import type { FlightActions } from '@shared/model';
import { statistics } from '@shared/stats';
import { Entries } from '@/history/Entries';
import { Period } from '@/history/Period';
import { Reports } from '@/history/Reports';
import { Summary } from '@/history/Summary';
import { flightReport } from '@shared/report';
import { ownerRoutes } from '@/history/routes';
import { useAnimatedResize } from '@/hooks/useAnimatedResize';
import { Button } from '@/components/Button';
import '@/history/logbook.css';

export function Logbook(props: FlightActions | { years: PublicYears }) {
  const [selected, setSelected] = useState('all');
  const page = useRef<HTMLElement>(null);
  const resize = useAnimatedResize();
  const flights = 'flights' in props ? props.flights : undefined;
  const shared = 'years' in props ? props.years : undefined;
  const years = useMemo(() => {
    const options = shared
      ? Object.keys(shared).filter((key) => key !== 'all')
      : [...new Set(flights?.map((f) => f.date.slice(0, 4)))];
    return options.sort().reverse();
  }, [flights, shared]);
  const year = years.includes(selected) ? selected : 'all';

  function changeYear(next: string) {
    if (next === year) return;
    // Keep the globe live outside the text snapshots and resize only its sticky frame.
    const hero = page.current!.querySelector<HTMLElement>('.lb-hero')!;
    resize(hero, () => setSelected(next), true);
  }

  const controls = years.length > 0 && <Period years={years} value={year} onChange={changeYear} />;
  return (
    <section ref={page} className="lb map-page" aria-label="Flight statistics">
      <h1 className="visually-hidden">Logbook</h1>
      {'years' in props ? (
        <PublicSummary years={props.years} year={year} controls={controls} />
      ) : (
        <OwnerSummary {...props} year={year} controls={controls} />
      )}
    </section>
  );
}

function PublicSummary({ years, year, controls }: { years: PublicYears; year: string; controls: ReactNode }) {
  const stats = years[year];
  return (
    <Summary
      year={year}
      stats={stats}
      routes={stats.routes}
      controls={controls}
      reports={<Reports report={{ ...stats.report, activity: years.all.activity }} stats={stats} year={year} />}
    />
  );
}

function OwnerSummary({ flights, tracks, edit, inspect, year, controls }: FlightActions & {
  year: string;
  controls: ReactNode;
}) {
  const entries = useMemo(
    () => (year === 'all' ? flights : flights.filter((f) => f.date.startsWith(year))),
    [flights, year],
  );
  const stats = useMemo(() => statistics(entries), [entries]);
  const report = useMemo(() => stats.flights ? flightReport(flights, year) : undefined, [flights, year, stats.flights]);
  const routes = useMemo(() => ownerRoutes(entries, tracks), [entries, tracks]);

  return (
    <Summary
      year={year}
      stats={stats}
      routes={routes}
      reports={report && <Reports report={report} stats={stats} year={year} inspect={inspect} />}
      entries={entries.length > 0 && <Entries flights={entries} inspect={inspect} />}
      controls={controls}
    >
      {entries.length ? (
        <>
          <h2>A sky unwritten</h2>
          <p>Mark a flight as arrived to trace the first line.</p>
        </>
      ) : (
        <>
          <h2>Start your logbook</h2>
          <p>Add a past flight to see your routes and totals.</p>
          <div className="row sky-actions">
            <Button variant="primary" onClick={() => edit()}>
              <Plus size={17} aria-hidden />
              Add flight
            </Button>
          </div>
        </>
      )}
    </Summary>
  );
}
