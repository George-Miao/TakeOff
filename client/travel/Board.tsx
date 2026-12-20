import { useMemo, useRef, type MouseEvent, type ReactNode } from 'react';
import { Progress } from '@base-ui/react/progress';
import { Link } from 'react-router';
import {
  AlertTriangle,
  Armchair,
  Briefcase,
  CircleAlert,
  Clock3,
  Plane,
  PlaneLanding,
  PlaneTakeoff,
  Route as RouteIcon,
  Timer,
} from 'lucide-react';
import { airport, distanceKm } from '@shared/airports';
import type { PublicLeg } from '@shared/http';
import { expiresAt, resolve } from '@shared/live';
import type { Flight, FlightActions, Report, Route, TrackInfo } from '@shared/model';
import { paths } from '@shared/navigation';
import { Banner } from '@/components/Banner';
import { Globe } from '@/components/Globe';
import {
  Direction,
  FlightNumber,
  RouteName,
  FlightStatus,
  outcomes,
  statusLabels,
} from '@/travel/Itinerary';
import { terminalFor } from '@shared/terminals';
import { age, compactDuration, dateLabel, minutes, parts, scheduleChange, timing, zone } from '@/travel/timing';

type Leg = Flight | PublicLeg;

function reportsFor(leg: Leg, reports?: FlightActions['reports']) {
  if ('id' in leg) return reports?.[leg.id] ?? [];
  return leg.report ? [leg.report] : [];
}

function StatusLabel({ flight, report }: { flight: Leg; report?: Report }) {
  const status = report?.status ?? 'unknown';
  if (status === 'unknown') return <FlightStatus status={flight.outcome} />;
  return (
    <span className="tf-badges">
      <FlightStatus status={status} />
      {flight.outcome !== 'planned' && outcomes[flight.outcome] !== statusLabels[status] && (
        <FlightStatus status={flight.outcome} />
      )}
    </span>
  );
}

type Moment = ReturnType<typeof timing>;

function dayOffset(day: string, localDate: string) {
  if (day === localDate) return null;
  const offset = (Date.parse(localDate) - Date.parse(day)) / 86_400_000;
  return <sup title={dateLabel(localDate)}>{offset > 0 ? '+' : ''}{offset}</sup>;
}

interface RunwayEvent {
  actual?: string;
  scheduled?: string;
  airport: string;
}

function RunwayTime({
  event,
  side,
  code,
  offsetFrom,
}: {
  event: RunwayEvent;
  side: 'departure' | 'arrival';
  code: string;
  offsetFrom?: string;
}) {
  const { actual, scheduled, airport } = event;
  const best = actual ?? scheduled;
  if (!best) return null;
  const leaving = side === 'departure';
  const Icon = leaving ? PlaneTakeoff : PlaneLanding;
  const localCode = actual ? airport : code;
  const local = parts(best, localCode);
  const change = scheduleChange(scheduled, actual);
  return (
    <div className="tf-runway" data-change={change?.trend}>
      <span>
        <Icon size={16} aria-hidden /> {leaving ? 'Takeoff' : 'Landing'}
        {airport !== code && <> · <abbr>{localCode}</abbr></>}
      </span>
      <time dateTime={best}>
        {local.time}{offsetFrom && dayOffset(offsetFrom, local.date)} <small>{zone(best, localCode)}</small>
      </time>
      {change && <div className="tf-revision"><b className="tf-clock">{change.difference}</b></div>}
    </div>
  );
}

function UnknownTime() {
  return (
    <>
      <span className="tf-time-placeholder" aria-hidden="true">--:--</span>
      <span className="visually-hidden">Time unknown</span>
    </>
  );
}

function gateFor(flight: Leg, side: 'departure' | 'arrival', report?: Report) {
  if (side === 'departure') return report?.gate || flight.departureGate;
  if (report?.arrivalGate) return report.arrivalGate;
  if (!flight.divertedTo && report?.status !== 'diverted') return flight.arrivalGate;
}

function GateBadge({ side, gate }: { side: 'departure' | 'arrival'; gate?: string }) {
  const departure = side === 'departure';
  const Icon = departure ? PlaneTakeoff : PlaneLanding;
  return (
    <b className={gate ? undefined : 'tf-gate-empty'} title={departure ? 'Departure gate' : 'Arrival gate'}>
      <Icon size={16} aria-hidden />
      <span className="visually-hidden">Gate {gate ? '' : 'unavailable'}</span>
      {gate ? <strong>{gate}</strong> : (
        <svg className="tf-gate-placeholder" aria-hidden viewBox="0 0 16 4">
          <path d="M0 2h7m2 0h7" stroke="currentColor" strokeWidth="2" />
        </svg>
      )}
    </b>
  );
}

function TimeBlock({
  side,
  event,
  gate,
  terminal,
  belt,
  offsetFrom,
  runway,
}: {
  side: 'departure' | 'arrival';
  event: Moment;
  gate?: string;
  terminal?: ReturnType<typeof terminalFor>;
  belt?: string;
  offsetFrom?: string;
  runway?: RunwayEvent;
}) {
  const { best, revisedCode, code, trend, difference } = event;
  const local = best && parts(best, revisedCode);
  const place = airport(revisedCode);
  return (
    <div className="tf-stop" data-side={side} data-change={trend}>
      <Direction side={side} />
      <div className="tf-airport">
        <abbr>{revisedCode}</abbr>
        {place && <span>{place.name || place.city}</span>}
      </div>
      <div className="tf-stop-info">
        <div className="tf-moment tf-clock">
          {best && local ? (
            <>
              <time dateTime={best}>{local.time}{offsetFrom && dayOffset(offsetFrom, local.date)}</time>
              <b>{zone(best, revisedCode)}</b>
            </>
          ) : (
            <UnknownTime />
          )}
        </div>
        {difference && (
          <div className="tf-revision">
            <b className="tf-clock">{difference}</b>
          </div>
        )}
      </div>
      <div className="tf-gate">
        <div className="tf-gate-badges">
          <GateBadge side={side} gate={gate} />
          {belt && (
            <b title="Baggage belt">
              <Briefcase size={16} aria-hidden />
              <span className="visually-hidden">Belt </span>
              <strong>{belt}</strong>
            </b>
          )}
        </div>
        {terminal && <span title={`${terminal.source} terminal`}>{terminal.label}</span>}
      </div>
      {runway && (
        <RunwayTime event={runway} side={side} code={code} offsetFrom={local ? undefined : offsetFrom} />
      )}
    </div>
  );
}

function blockTime(departure: Moment, arrival: Moment) {
  const actual = departure.actual && arrival.actual;
  const start = actual ? departure.actual : departure.schedule;
  const end = actual ? arrival.actual : arrival.schedule;
  if (!start || !end) return;
  const length = minutes(start, end);
  if (length > 0) return { label: actual ? 'Actual' : 'Scheduled', value: compactDuration(length) };
}

function countdown(event: Moment, arriving: boolean, now: number) {
  if (!event.best) return;
  const remaining = Math.ceil((Date.parse(event.best) - now) / 60_000);
  if (remaining <= 0) return;
  const days = Math.floor(remaining / 1440);
  const hours = Math.floor((remaining % 1440) / 60);
  const value = days ? `${days}d${hours ? ` ${hours}h` : ''}` : compactDuration(remaining);
  return { label: arriving ? 'Arrives in' : 'Departs in', value };
}

function Advisory({ flight, report }: { flight: Pick<Flight, 'to' | 'divertedTo'>; report?: Report }) {
  let text: ReactNode;
  switch (report?.status) {
    case 'uncertain':
      text = 'The status is unconfirmed. Check with your airline before changing your plans.';
      break;
    case 'diverted':
      text = flight.divertedTo
        ? <>Diverted to <abbr>{flight.divertedTo}</abbr>. Original destination: <abbr>{flight.to}</abbr>.</>
        : 'Diversion reported. The new destination is not confirmed.';
      break;
    case 'canceled':
      text = 'Cancellation reported. Contact your airline about rebooking.';
      break;
    case 'delayed':
      if (!report.departure && !report.arrival) text = 'Delay reported. No revised time is available yet.';
      break;
  }
  if (!text && flight.divertedTo)
    text = <>Recorded diversion: <abbr>{flight.divertedTo}</abbr> instead of <abbr>{flight.to}</abbr>.</>;
  if (!text) return null;
  return (
    <div className="tf-advisory">
      <AlertTriangle size={18} aria-hidden="true" />
      <span>{text}</span>
    </div>
  );
}

function Elapsed({ departure, arrival, now, departed }: {
  departure?: string;
  arrival?: string;
  now: number;
  departed: boolean;
}) {
  if (!departure || !arrival) return null;
  const start = Date.parse(departure);
  const end = Date.parse(arrival);
  if (now <= start || now >= end) return null;
  const elapsed = now - start;
  const duration = compactDuration(Math.floor(elapsed / 60_000), '');
  return (
    <Progress.Root
      className="tf-elapsed"
      value={Math.floor((elapsed / (end - start)) * 100)}
      aria-label={departed ? 'Time since departure' : 'Estimated time since departure'}
      aria-valuetext={duration}
    >
      <Progress.Track className="tf-elapsed-track">
        <Progress.Indicator className="tf-elapsed-fill">
          {departed && <Plane size={20} strokeWidth={1.25} fill="currentColor" aria-hidden />}
        </Progress.Indicator>
      </Progress.Track>
      <span className="tf-elapsed-value">{duration}</span>
    </Progress.Root>
  );
}

export function legRoute(flight: Flight, report?: Report, info?: TrackInfo): Route {
  const track = info?.track;
  const destination = flight.divertedTo ?? flight.to;
  const last = info?.state === 'recording' ? track?.paths.at(-1)?.at(-1) : undefined;
  const useTrack = last && (!report?.position || (last[2] ?? 0) > (report.position[2] ?? 0));
  const position = useTrack ? last : report?.position;
  return {
    from: flight.from,
    to: destination,
    paths: track?.paths.some((path) => path.length > 1) ? track.paths : undefined,
    position,
  };
}

export function RouteMap({ flight, report, info }: { flight: Flight; report?: Report; info?: TrackInfo }) {
  const routes = useMemo(() => [legRoute(flight, report, info)], [flight, report, info]);
  return (
    <div className="tf-map-surface">
      <Globe routes={routes} />
    </div>
  );
}

export function FlightUpdates({ limited }: { limited?: boolean }) {
  return (
    <div className="tf-updates">
      <Banner message={limited ? 'Flight updates may be limited.' : undefined}>
        <Link to={paths.settings}>View details</Link>
      </Banner>
    </div>
  );
}

type BoardProps = {
  flight: Leg;
  reports?: Report[];
  now: number;
  updatesLimited?: boolean;
} & ({ detail: true; open?: never } | { detail?: false; open?: () => void });

export function FlightBoard({ flight, reports, now, detail, open, updatesLimited }: BoardProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const booking = 'id' in flight ? flight : undefined;
  const report = resolve(reports ?? reportsFor(flight), now);
  const departure = timing(flight, report, 'departure');
  const arrival = timing(flight, report, 'arrival');
  const destination = flight.divertedTo ?? flight.to;
  const route = <RouteName from={flight.from} to={destination} />;
  const km = distanceKm(flight.from, destination);
  const distance = km ? `${Math.round(km).toLocaleString()} km` : undefined;
  const length = blockTime(departure, arrival);
  const status = report?.status;
  const diverted = !!flight.divertedTo || status === 'diverted';
  const active =
    flight.outcome === 'planned' && !diverted && !arrival.actual && !booking?.landing && !report?.landing &&
    !['arrived', 'landed', 'canceled', 'uncertain'].includes(status ?? '');
  // A past scheduled departure alone is not confirmation that the plane left.
  const left = !!(departure.actual || booking?.takeoff || report?.takeoff || status === 'departed' || status === 'airborne');
  const progress = active && <Elapsed departure={departure.best} arrival={arrival.best} now={now} departed={left} />;
  const event = left ? arrival : departure;
  const next = active && (status !== 'delayed' || event.revised) ? countdown(event, left, now) : undefined;
  const metric = next ?? (length
    ? { label: `${length.label} time`, value: length.value }
    : distance && { label: 'Direct distance', value: distance });
  const plane = report?.aircraft || report?.registration ? report : booking;
  const aircraft = !detail && plane && [plane.aircraft, plane.registration].filter(Boolean).join(' · ');

  function openFromCard(event: MouseEvent<HTMLElement>) {
    if (event.target instanceof Element && event.target.closest('a, button')) return;
    if (window.getSelection()?.isCollapsed === false) return;
    // Return focus to the route when the dialog closes, even for a click on the times.
    trigger.current?.focus({ preventScroll: true });
    open?.();
  }

  return (
    <article className={detail ? 'tf-board' : 'panel tf-board'} onClick={open ? openFromCard : undefined}>
      {detail ? (
        <header className="tf-detail-hero">
          <div className="tf-detail-route">
            <h2>{route}</h2>
            <StatusLabel flight={flight} report={report} />
          </div>
          <dl className="tf-metrics">
            {next && <div><dt>{next.label}</dt><dd>{next.value}</dd></div>}
            {length && <div><dt>Duration</dt><dd>{length.value}</dd></div>}
            {distance && <div><dt>Distance</dt><dd>{distance}</dd></div>}
          </dl>
          {progress}
          <FlightUpdates limited={updatesLimited} />
        </header>
      ) : (
        <header className="tf-banner">
          <div className="tf-id">
            <FlightNumber flight={flight} />
            <StatusLabel flight={flight} report={report} />
          </div>
          <h2>
            {open ? (
              <button type="button" ref={trigger} className="tf-board-open" aria-haspopup="dialog" onClick={open}>
                {route}
              </button>
            ) : route}
          </h2>
          <div className="tf-headline">
            <time dateTime={flight.date}>{dateLabel(flight.date)}</time>
            {metric && <span>{metric.label} <strong>{metric.value}</strong></span>}
          </div>
          <FlightUpdates limited={updatesLimited} />
        </header>
      )}
      <div className="tf-body">
        {!detail && progress}
        <Advisory flight={flight} report={report} />
        {/* ODPT context contains generation timestamps, not a travel advisory. */}
        {report?.context && reports?.map((item, index) =>
          item.context && item.source !== 'ODPT' && item.source !== 'Avinor' && expiresAt(item) > now && (
            <div className="tf-context" key={`${item.source}-${index}`}>
              <CircleAlert size={16} aria-hidden />
              <div>
                {item.source === 'FAA' && <b>Airport conditions</b>}
                <p>{item.context}</p>
              </div>
            </div>
          )
        )}
        <div className="tf-stops">
          <TimeBlock
            side="departure"
            event={departure}
            gate={gateFor(flight, 'departure', report)}
            terminal={terminalFor(flight, 'departure', report, active)}
            runway={detail ? {
              actual: booking?.takeoff ?? report?.takeoff,
              scheduled: booking?.scheduledTakeoff,
              airport: flight.from,
            } : undefined}
          />
          {!detail && (
            <div className="tf-connection">
              {next && length && <span><Clock3 size={15} aria-hidden /> {length.value}</span>}
              {(next || length) && distance && <span><RouteIcon size={15} aria-hidden /> {distance} direct</span>}
            </div>
          )}
          <TimeBlock
            side="arrival"
            event={arrival}
            gate={gateFor(flight, 'arrival', report)}
            terminal={terminalFor(flight, 'arrival', report, active)}
            belt={report?.belt}
            offsetFrom={flight.date}
            runway={detail ? {
              actual: booking?.landing ?? report?.landing,
              scheduled: diverted ? undefined : booking?.scheduledLanding,
              airport: destination,
            } : undefined}
          />
        </div>
        {!detail && booking && (booking.seat || booking.cabin || aircraft) && (
          <div className="tf-booking">
            {(booking.seat || booking.cabin) && (
              <span>
                <Armchair size={18} aria-hidden />
                {booking.seat && <b><span className="visually-hidden">Seat </span>{booking.seat}</b>}
                {booking.cabin && <span>{booking.cabin}</span>}
              </span>
            )}
            {aircraft && (
              <span>
                <Plane size={17} aria-hidden />
                <span className="visually-hidden">
                  {plane === report && 'Reported '}
                  {plane?.aircraft ? 'Aircraft' : 'Registration'}
                </span>
                <b>{aircraft}</b>
              </span>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

function RowTime({ event, side, flight, report }: {
  event: Moment;
  side: 'departure' | 'arrival';
  flight: Leg;
  report?: Report;
}) {
  const { best, revisedCode, difference, trend } = event;
  // Visitors cannot open the detail sheet for a connecting flight.
  const gate = 'id' in flight ? undefined : gateFor(flight, side, report);
  const terminal = 'id' in flight ? undefined : terminalFor(flight, side, report, false);
  const local = best && parts(best, revisedCode);
  const timezone = best && zone(best, revisedCode);
  return (
    <span className="tf-row-time" data-side={side} data-change={trend}>
      <Direction side={side} />
      <span className="tf-row-clock">
        <abbr>{revisedCode}</abbr>
        {best && local ? (
          <time
            dateTime={best}
            className="tf-clock"
            title={timezone}
            aria-label={`${local.time} ${timezone}, ${dateLabel(local.date)}`}
          >
            {local.time}{dayOffset(flight.date, local.date)}
          </time>
        ) : (
          <UnknownTime />
        )}
      </span>
      {difference && <small className="tf-clock">{difference}</small>}
      {(gate || terminal) && (
        <small className="tf-row-boarding">
          {gate && <GateBadge side={side} gate={gate} />}
          {terminal && <span>{terminal.label}</span>}
        </small>
      )}
    </span>
  );
}

export function FlightRow({
  flight,
  reports = [],
  now,
  open,
  current = false,
}: {
  flight: Leg;
  reports?: Report[];
  now: number;
  open?: () => void;
  current?: boolean;
}) {
  const report = resolve(reports, now);
  const departure = timing(flight, report, 'departure');
  const arrival = timing(flight, report, 'arrival');
  const length = blockTime(departure, arrival);
  const showStatus = flight.outcome !== 'planned' ||
    (report?.status && report.status !== 'unknown' && report.status !== 'scheduled');
  const Row = open ? 'button' : 'div';
  return (
    <div className={current ? 'tf-row tf-current' : 'tf-row'}>
      <Row
        type={open ? 'button' : undefined}
        onClick={open}
        className="tf-leg"
        disabled={current || undefined}
        aria-current={current || undefined}
      >
        <span className="tf-leg-body">
          <span className="tf-leg-meta">
            <FlightNumber flight={flight} />
            {showStatus ? (
              <StatusLabel flight={flight} report={report} />
            ) : length && (
              <span className="tf-leg-length" title={`${length.label} duration`}>
                <Clock3 size={13} aria-hidden /> {length.value}
              </span>
            )}
          </span>
          <RouteName from={flight.from} to={flight.divertedTo ?? flight.to} />
          <span className="tf-leg-route">
            <RowTime event={departure} side="departure" flight={flight} report={report} />
            <RowTime event={arrival} side="arrival" flight={flight} report={report} />
          </span>
          {report && (
            <span className="tf-leg-update">
              {'id' in flight && report.gate && <GateBadge side="departure" gate={report.gate} />}
              <span>Updated {age(report.at, now)}</span>
            </span>
          )}
        </span>
        {current && (
          <svg className="tf-leg-watermark" viewBox="0 0 112 64" fill="currentColor" aria-hidden>
            <circle cx="4" cy="39" r="2.5" />
            <path
              d="M10 45C25 58 45 64 60 52"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray="4 5"
            />
            <Plane x={50} size={62} fill="currentColor" strokeWidth={0.8} />
          </svg>
        )}
      </Row>
    </div>
  );
}

function Layover({
  from,
  to,
  reports,
  now,
}: {
  from: Leg;
  to: Leg;
  reports?: FlightActions['reports'];
  now: number;
}) {
  const incoming = resolve(reportsFor(from, reports), now);
  const outgoing = resolve(reportsFor(to, reports), now);
  const arrival = timing(from, incoming, 'arrival');
  const departure = timing(to, outgoing, 'departure');
  const stop = from.divertedTo ?? from.to;
  const changedAirport = stop !== to.from;
  const gap = arrival.best && departure.best ? minutes(arrival.best, departure.best) : undefined;
  const interrupted = [from.outcome, to.outcome, incoming?.status, outgoing?.status].some(
    (s) => s === 'canceled' || s === 'diverted' || s === 'uncertain' || s === 'skipped',
  );
  const overlap = gap !== undefined && gap < 0;
  const length = interrupted
    ? 'Check connection'
    : gap === undefined
      ? <UnknownTime />
      : `${compactDuration(Math.abs(gap))}${overlap ? ' overlap' : ''}`;
  const location = changedAirport
    ? <>from <abbr>{stop}</abbr> to <abbr>{to.from}</abbr></>
    : <>at <abbr>{stop}</abbr></>;
  return (
    <div className={`tf-layover${interrupted || overlap || changedAirport ? ' tf-disrupted' : ''}`}>
      <Timer size={17} aria-hidden="true" />
      <b>{length} {location}</b>
    </div>
  );
}

export function Timeline({
  trips,
  reports,
  now,
  inspect,
  current,
}: Partial<Pick<FlightActions, 'reports' | 'inspect'>> & {
  trips: Leg[][];
  now: number;
  current?: string;
}) {
  // Keep each trip's connections intact even when a layover crosses midnight.
  const days = new Map<string, ReactNode[]>();
  for (const trip of trips) {
    for (let index = 0; index < trip.length;) {
      const leg = trip[index];
      let cards = days.get(leg.date);
      if (!cards) {
        cards = [];
        days.set(leg.date, cards);
      }
      const rows: ReactNode[] = [];
      do {
        const previous = trip[index - 1];
        const flight = trip[index++];
        rows.push(
          <div key={'id' in flight ? flight.id : rows.length}>
            {previous && <Layover from={previous} to={flight} reports={reports} now={now} />}
            <FlightRow
              flight={flight}
              reports={reportsFor(flight, reports)}
              now={now}
              current={'id' in flight && current === flight.id}
              open={inspect && 'id' in flight ? () => inspect(flight) : undefined}
            />
          </div>,
        );
      } while (trip[index]?.date === leg.date);
      cards.push(<div className="panel tf-timeline" key={'id' in leg ? leg.id : cards.length}>{rows}</div>);
    }
  }
  return (
    <div className="tf-days">
      {Array.from(days, ([day, cards]) => (
        <section key={day} className="tf-day">
          <h3><time dateTime={day}>{dateLabel(day)}</time></h3>
          {cards}
        </section>
      ))}
    </div>
  );
}
