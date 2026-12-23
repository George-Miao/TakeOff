import { useRef, useState } from 'react';
import { ArrowRight, ChevronRight, Plane } from 'lucide-react';
import { airport } from '@shared/airports';
import type { Flight, FlightActions } from '@shared/model';
import type { Stats } from '@shared/stats';
import { Dialog, DialogPresence } from '@/components/Dialog';
import { Dropdown } from '@/components/Dropdown';
import { useAnimatedResize } from '@/hooks/useAnimatedResize';
import { FlightBoard } from '@/travel/Board';
import { Carrier } from '@/travel/Itinerary';
import { compactDuration, dateLabel } from '@/travel/timing';
import { Activity, measures, quantity } from './Activity';
import { Flag } from './Flag';
import { arrivalScale, coverage, type FlightReport, type Group, type Measure, type RecordEntry } from './report';
import './reports.css';

const count = new Intl.NumberFormat('en', { maximumFractionDigits: 0 }).format;
const groups = { airline: 'Airlines', aircraft: 'Aircraft', registration: 'Tails' };
const subjects = { airline: 'airline', aircraft: 'aircraft type', registration: 'tail number' };

function onTime(measured: number, late: number) {
  return `${Math.round((measured - late) * 100 / measured)}%`;
}

const breakdowns = [{ value: 'overall', label: 'Overall' }, { value: 'airlines', label: 'By airline' }];

function ArrivalTimes({ histogram }: { histogram: number[] }) {
  const peak = Math.max(...histogram);
  return (
    <div className="lb-histogram" role="img" aria-label="Arrivals by minutes from schedule, in five-minute intervals">
      {histogram.map((flights, index) => {
        const minute = (index - arrivalScale.zero) * arrivalScale.step;
        const band = minute < 0 ? 0 : minute < 15 ? 1 : minute < 60 ? 2 : 3;
        const interval = index === 0 ? 'Over 30 min early' : minute === 60 ? '1h+ late'
          : minute < 0 ? `${-minute - arrivalScale.step + 1}-${-minute} min early`
          : `${minute}-${minute + arrivalScale.step - 1} min after schedule`;
        return (
          <span key={minute} data-band={band} title={`${interval}: ${quantity('flights', flights)}`}>
            <i style={{ height: `${100 * flights / peak}%` }} />
            {minute % 30 === 0 && <small>{minute > 0 ? '+' : ''}{minute}m</small>}
          </span>
        );
      })}
    </div>
  );
}

function ArrivalReport({ arrivals, stats }: { arrivals: FlightReport['arrivals']; stats: Stats }) {
  const panel = useRef<HTMLElement>(null);
  const resize = useAnimatedResize();
  const [mode, setMode] = useState('overall');
  const { early, overHour, recovered, departures, airlines } = arrivals;
  const { flights, delays: { measured, count: late, minutes: lost } } = stats;
  const bands = [
    { label: 'Early', count: early },
    { label: '0-14 min', count: measured - early - late },
    { label: '15-59 min late', count: late - overHour },
    { label: '1h+ late', count: overHour },
  ];
  return (
    <section ref={panel} className="panel lb-report lb-arrivals" aria-label="Arrival report">
      <header>
        <h2>Arrivals</h2>
        {airlines.length > 0 && (
          <Dropdown label="Arrival breakdown" items={breakdowns} value={mode}
            onChange={(next) => resize(panel.current!, () => setMode(next))} />
        )}
      </header>
      <div className="lb-arrival-rate">
        <div><strong>{onTime(measured, late)}</strong> On time</div>
        <div><strong>{compactDuration(lost)}</strong> Lost to delays</div>
      </div>
      {mode === 'overall' || !airlines.length ? (
        <div className="lb-punctuality">
          <ArrivalTimes histogram={arrivals.histogram} />
          <dl>
            {bands.map((band, index) => (
              <div key={band.label}><dt><i data-band={index} />{band.label}</dt><dd>{count(band.count)}</dd></div>
            ))}
          </dl>
        </div>
      ) : (
        <div className="lb-airline-times">
          <small>On time · {airlines.length} {airlines.length === 1 ? 'airline' : 'airlines'}</small>
          <ol aria-label="On time by airline" tabIndex={0}>
            {airlines.map((row) => (
              <li key={row.flight.airline}>
                <span><Carrier flight={row.flight} /></span>
                <small>{row.measured - row.delays} of {row.measured}</small><b>{onTime(row.measured, row.delays)}</b>
              </li>
            ))}
          </ol>
        </div>
      )}
      <div className="lb-delay-facts">
        <small>{count(late)} of {count(measured)} arrived 15+ min late{late > 0 && ` · ${compactDuration(Math.round(lost / late))} average delay`}</small>
        {departures > 0 && <small title="Departed 15+ minutes late but arrived on time">
          {count(recovered)} recovered from a late departure
        </small>}
        {measured !== flights && <small>{measured} of {flights} arrivals measured</small>}
      </div>
    </section>
  );
}

function City({ code }: { code: string }) {
  const stop = airport(code);
  return <span>{stop?.country && <Flag country={stop.country} />}{stop?.city}</span>;
}

function RecordRoute({ record }: { record: RecordEntry }) {
  const [flight] = record.flights;
  const to = flight.divertedTo ?? flight.to;
  return (
    <>
      <span>{record.title}{flight.number && ` · ${flight.number}`}</span>
      <span className="lb-crossing">
        <abbr>{flight.from}</abbr>
        <span className="lb-flight-line" role="img" aria-label="to">
          <svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden>
            <path d="M1 26 Q50 -14 99 26" pathLength="100" />
          </svg>
          <Plane size={18} fill="currentColor" aria-hidden />
        </span>
        <abbr>{to}</abbr>
      </span>
      <span className="lb-cities">
        <City code={flight.from} />
        <City code={to} />
      </span>
      <span className="lb-ticket-stub">
        <strong>{count(record.value)} <span>km</span></strong>
        <span>{dateLabel(flight.date)}</span>
      </span>
    </>
  );
}

function PersonalRecords({ records, inspect }: { records: RecordEntry[]; inspect?: FlightActions['inspect'] }) {
  const [selection, setSelection] = useState<RecordEntry>();
  return (
    <section className="panel lb-report lb-records" aria-label="Personal records">
      <header><h2>Personal records</h2></header>
      {records.map((record, index) => {
        const { title, metric, value, flights } = record;
        const first = flights[0];
        const detail = flights.length === 1 && inspect;
        const featured = index === 0 && metric === 'km' && value > 0;
        return (
          <button key={title} type="button" className={featured ? 'lb-ticket' : 'lb-record'}
            aria-haspopup={detail ? undefined : 'dialog'} onClick={() => detail ? detail(first) : setSelection(record)}>
            {featured ? <RecordRoute record={record} /> : (
              <>
                <span>
                  <b>{title}</b>
                  <small>
                    {flights.length === 1 ? (
                      <><abbr>{first.from}</abbr><ArrowRight size={13} role="img" aria-label="to" />
                        <abbr>{first.divertedTo ?? first.to}</abbr>{first.number && ` · ${first.number}`}</>
                    ) : dateLabel(first.date)}
                  </small>
                </span>
                <strong>{quantity(metric, value)}</strong>
              </>
            )}
            <ChevronRight size={17} aria-hidden />
          </button>
        );
      })}
      <DialogPresence>
        {selection && (
          <Dialog title={`${selection.title} · ${quantity(selection.metric, selection.value)}`} close={() => setSelection(undefined)}>
            <div className="tf-layout">
              {selection.flights.map((flight) => <FlightBoard key={flight.id} flight={flight} now={Date.now()} />)}
            </div>
          </Dialog>
        )}
      </DialogPresence>
    </section>
  );
}

function FleetShare({ share, measure }: { share: number; measure: Measure }) {
  const percent = Math.round(share * 100);
  const label = measure === 'km' ? 'distance' : measure === 'minutes' ? 'flight time' : 'flights';
  return (
    <div className="lb-share" role="img" aria-label={`${percent}% of ranked ${label}`}>
      <svg viewBox="0 0 80 80" aria-hidden>
        <circle cx="40" cy="40" r="36" />
        <circle cx="40" cy="40" r="36" pathLength="100" strokeDasharray={`${share * 100} 100`} />
      </svg>
      {percent}%
    </div>
  );
}

function FleetName({ group, flight }: { group: Group; flight: Flight }) {
  if (group === 'airline') return <Carrier flight={flight} />;
  if (group === 'registration') return <><abbr>{flight.registration}</abbr><small>{flight.aircraft}</small></>;
  return flight.aircraft;
}

function Fleet({ rankings, total }: { rankings: FlightReport['rankings']; total: number }) {
  const panel = useRef<HTMLElement>(null);
  const resize = useAnimatedResize();
  const [group, setGroup] = useState<Group>('airline');
  const [choice, setOrder] = useState<Measure>('flights');
  const available = (Object.keys(groups) as Group[]).filter((key) => rankings[key].length);
  if (!available.length) return null;
  const selected = available.includes(group) ? group : available[0];
  const items = measures.filter(({ value }) => rankings[selected].some((row) => coverage(row, value)));
  const order = items.some(({ value }) => value === choice) ? choice : 'flights';
  const rows = rankings[selected].filter((row) => coverage(row, order)).sort((a, b) => b[order] - a[order]);
  let known = 0;
  let sum = 0;
  for (const row of rows) {
    known += coverage(row, order);
    sum += row[order];
  }
  const leader = rows[0];
  return (
    <section ref={panel} className="panel lb-report lb-fleet" aria-label="Most flown">
      <header>
        <h2>Most flown</h2>
        {items.length > 1
          ? <Dropdown label="Rank by" items={items} value={order}
              onChange={(next) => resize(panel.current!, () => setOrder(next))} />
          : <small>Flights</small>}
      </header>
      <div className="tf-modes" role="group" aria-label="Rankings">
        {available.map((key) => (
          <button key={key} type="button" aria-pressed={key === selected}
            onClick={() => resize(panel.current!, () => setGroup(key))}>{groups[key]}</button>
        ))}
      </div>
      <div className="lb-leader" key={`${selected}-${order}`}>
        <div>
          <strong className="lb-fleet-name"><FleetName group={selected} flight={leader.flight} /></strong>
          <b>{quantity(order, leader[order])}</b>
          <div className="lb-leader-stats">
            {measures.map(({ value }) => value !== order && coverage(leader, value) === leader.flights && (
              <small key={value}>{quantity(value, leader[value])}</small>
            ))}
          </div>
        </div>
        {sum > 0 && <FleetShare share={leader[order] / sum} measure={order} />}
      </div>
      {rows.length > 1 && (
        <ol aria-label={groups[selected]} start={2} key={`ranks-${selected}-${order}`} tabIndex={0}>
          {rows.map((row, index) => index > 0 && (
            <li key={row.flight[selected]}>
              <span className="lb-rank">{String(index + 1).padStart(2, '0')}</span>
              <span className="lb-fleet-name"><FleetName group={selected} flight={row.flight} /></span>
              <span className="lb-bar" aria-hidden>
                {leader[order] > 0 && <span style={{ width: `${row[order] * 100 / leader[order]}%` }} />}
              </span>
              <b>{order === 'flights' ? count(row.flights) : quantity(order, row[order])}</b>
            </li>
          ))}
        </ol>
      )}
      <small key={selected}>
        {rows.length} {subjects[selected]}{rows.length === 1 ? '' : 's'}
        {' · '}{known < total && `${known} of `}{quantity('flights', total)}
      </small>
    </section>
  );
}

export function Reports({ report, stats, year, inspect }: {
  report: FlightReport;
  stats: Stats;
  year: string;
  inspect?: FlightActions['inspect'];
}) {
  const { activity, arrivals, records, rankings } = report;
  return (
    <div className="lb-reports">
      <Activity years={activity} year={year} stats={stats} />
      <Fleet rankings={rankings} total={stats.flights} />
      {stats.delays.measured > 0 && <ArrivalReport arrivals={arrivals} stats={stats} />}
      {records.length > 0 && <PersonalRecords records={records} inspect={inspect} />}
    </div>
  );
}
