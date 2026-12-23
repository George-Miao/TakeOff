import { memo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { Stats } from '@shared/stats';
import { Dropdown } from '@/components/Dropdown';
import { useAnimatedResize } from '@/hooks/useAnimatedResize';
import { compactDuration } from '@/travel/timing';
import { coverage, type ActivityYear, type Measure, type Metric, type Totals } from '@shared/report';
import './activity.css';

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const count = new Intl.NumberFormat('en', { maximumFractionDigits: 0 }).format;
export const measures = [
  { value: 'flights', label: 'Flights' },
  { value: 'km', label: 'Distance' },
  { value: 'minutes', label: 'Flight time' },
] satisfies { value: Measure; label: string }[];

const metrics = [...measures, { value: 'delays' as const, label: 'Late arrivals' }];

export function quantity(metric: Metric, value: number) {
  if (metric === 'minutes') return compactDuration(Math.round(value));
  if (metric === 'km') return `${count(value)} km`;
  const unit = metric === 'flights' ? 'flight' : 'late arrival';
  return `${count(value)} ${unit}${value === 1 ? '' : 's'}`;
}

function reading(month: Totals, metric: Metric) {
  const known = coverage(month, metric);
  if (month.flights && !known) return 'Unknown';
  const value = quantity(metric, month[metric]);
  return known < month.flights ? `${value} (${known}/${month.flights})` : value;
}

function navigate(event: KeyboardEvent<HTMLDivElement>, columns: boolean) {
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -12, ArrowDown: 12 }[event.key];
  if (!step || (columns && Math.abs(step) > 1)) return;
  const cells = event.currentTarget.querySelectorAll('button');
  const index = Array.prototype.indexOf.call(cells, event.target);
  event.preventDefault();
  cells[index + step]?.focus();
}

function mark(month: Totals, metric: Metric, max: number, prior = false) {
  const value = month[metric];
  const missing = month.flights > 0 && !coverage(month, metric);
  return (
    <i className={prior ? 'lb-prior' : undefined} data-unknown={missing || undefined}
      data-zero={!value || undefined} style={{ '--level': max ? value / max : 0 } as CSSProperties} />
  );
}

const MonthRow = memo(function MonthRow({ row, previous, metric, max, offset, active, select }: {
  row: ActivityYear;
  previous?: ActivityYear;
  metric: Metric;
  max: number;
  offset: number;
  active: number;
  select: (index: number) => void;
}) {
  return (
    <div className="lb-months">
      <span aria-hidden>{row.year}</span>
      {row.months.map((month, j) => {
        const comparison = previous ? `, ${previous.year}: ${reading(previous.months[j], metric)}` : '';
        const choose = () => select(offset + j);
        return (
          <button type="button" key={j} tabIndex={active === j ? 0 : -1}
            aria-label={`${months[j]} ${row.year}: ${reading(month, metric)}${comparison}`}
            aria-pressed={active === j} onFocus={choose} onClick={choose}
            onPointerMove={(event) => { if (event.pointerType === 'mouse' && j !== active) choose(); }}>
            {mark(month, metric, max)}
            {previous && mark(previous.months[j], metric, max, true)}
          </button>
        );
      })}
    </div>
  );
});

function Calendar({ years, year, metric }: { years: ActivityYear[]; year: string; metric: Metric }) {
  const selected = years.length === 1 ? years[0] : years.find((row) => row.year === year);
  const previous = selected && years.find((row) => +row.year === +year - 1);
  const rows = selected ? [selected] : years;
  let peak = 0;
  let max = -1;
  rows.forEach((row, i) => row.months.forEach((month, j) => {
    if (!coverage(month, metric) || month[metric] <= max) return;
    peak = i * 12 + j;
    max = month[metric];
  }));
  if (previous) for (const month of previous.months) max = Math.max(max, month[metric]);
  const [chosen, setActive] = useState(peak);
  const active = chosen < rows.length * 12 ? chosen : peak;
  const rowIndex = Math.floor(active / 12);
  const current = rows[rowIndex];
  const column = active % 12;
  const date = `${months[column]} ${current.year}`;
  const comparison = previous ? previous.months[column] : !selected ? current : undefined;
  const caption = previous ? `${months[column]} ${previous.year}` : `${current.year} total`;
  return (
    <div className="lb-calendar" data-metric={metric} data-comparison={!!previous || undefined}>
      <div className="lb-reading">
        <span key={date}>
          <span>{date}</span>
          <b>{reading(current.months[column], metric)}</b>
        </span>
        {comparison && <span key={caption}><span>{caption}</span><b>{reading(comparison, metric)}</b></span>}
      </div>
      <div className={selected ? 'lb-columns' : 'lb-matrix'} role="group" aria-label="Monthly activity"
        onKeyDown={(event) => navigate(event, !!selected)}>
        <div className="lb-axis" aria-hidden>
          {months.map((name, i) => <span key={name} data-active={column === i || undefined}>{name[0]}<span>{name.slice(1)}</span></span>)}
        </div>
        {rows.map((row, i) => (
          <MonthRow key={row.year} row={row} previous={previous} metric={metric} max={max}
            offset={i * 12} active={i === rowIndex ? column : -1} select={setActive} />
        ))}
      </div>
    </div>
  );
}

export function Activity({ years, year, stats }: { years: ActivityYear[]; year: string; stats: Stats }) {
  const panel = useRef<HTMLElement>(null);
  const resize = useAnimatedResize();
  const [choice, setChoice] = useState<Metric>('flights');
  const available = metrics.filter(({ value }) => {
    if (value === 'km') return stats.distanceFlights;
    if (value === 'minutes') return stats.duration.actual.flights + stats.duration.scheduled.flights;
    if (value === 'delays') return stats.delays.measured;
    return true;
  });
  const metric = available.some(({ value }) => value === choice) ? choice : 'flights';
  return (
    <section ref={panel} className="panel lb-report lb-activity" aria-label="Flight activity">
      <header>
        <h2>Flight activity</h2>
        {available.length > 1
          ? <Dropdown label="Activity metric" items={available} value={metric}
              onChange={(next) => resize(panel.current!, () => setChoice(next))} />
          : <small>Flights</small>}
      </header>
      <Calendar key={`${year}-${metric}`} years={years} year={year} metric={metric} />
    </section>
  );
}
