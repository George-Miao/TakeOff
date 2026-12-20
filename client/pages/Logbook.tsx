import { ReactNode, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Plus } from 'lucide-react';
import type { FlightActions } from '@shared/model';
import { statistics, type Stats } from '@shared/stats';
import { Entries } from '@/history/Entries';
import { Period } from '@/history/Period';
import { Summary } from '@/history/Summary';
import { ownerRoutes } from '@/history/routes';
import { durationMs } from '@/styles/motion';
import { Button } from '@/components/Button';
import '@/history/logbook.css';

export function Logbook(props: FlightActions | { years: Record<string, Stats> }) {
  const [selected, setSelected] = useState('all');
  const tools = useRef<HTMLDivElement>(null);
  const resize = useRef<Animation>(null);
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
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      resize.current?.cancel();
      setSelected(next);
      return;
    }

    // The globe stays live outside the text snapshots. Animate its sticky frame, not the canvas.
    const hero = tools.current!.closest<HTMLElement>('.lb-hero')!;
    const update = () => {
      const from = hero.getBoundingClientRect().height;
      resize.current?.cancel();
      flushSync(() => setSelected(next));
      const to = hero.getBoundingClientRect().height;
      if (from === to) return;
      const frame = (height: number) => ({ height: `${height}px`, overflow: 'hidden' });
      const style = getComputedStyle(hero);
      resize.current = hero.animate([frame(from), frame(to)], {
        duration: durationMs(style, '--duration-layout'),
        easing: style.getPropertyValue('--ease-standard'),
      });
    };
    if (document.startViewTransition) document.startViewTransition(update);
    else update();
  }

  const controls = years.length > 0 && (
    <div ref={tools} className="row lb-tools">
      <Period years={years} value={year} onChange={changeYear} />
    </div>
  );
  return (
    <section className="lb map-page" aria-label="Flight statistics">
      <h1 className="visually-hidden">Logbook</h1>
      {'years' in props ? (
        <Summary year={year} stats={props.years[year]} routes={props.years[year].routes} controls={controls} />
      ) : (
        <OwnerSummary {...props} year={year} controls={controls} />
      )}
    </section>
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
      year={year}
      stats={stats}
      routes={routes}
      measured={measured}
      entries={entries.length > 0 && <Entries flights={entries} inspect={inspect} edit={edit} />}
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
