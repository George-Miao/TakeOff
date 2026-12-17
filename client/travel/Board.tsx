import { useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  AlertTriangle,
  Armchair,
  BaggageClaim,
  ChevronRight,
  CircleAlert,
  Clock3,
  Plane,
  PlaneLanding,
  PlaneTakeoff,
  RefreshCw,
  Route as RouteIcon,
  Timer,
} from 'lucide-react';
import { airport, distanceKm } from '@shared/airports';
import type { PublicLeg } from '@shared/http';
import { start } from '@shared/journeys';
import { expiresAt, resolve, statusHours, supportsUpdates } from '@shared/live';
import type { Flight, FlightActions, Provider, Report, Route, TrackInfo } from '@shared/model';
import { Globe } from '@/components/Globe';
import { SourceName } from '@/components/Shell';
import {
  Direction,
  FlightDate,
  FlightNumber,
  RouteName,
  StatusBadge,
  outcomes,
  statusLabels,
} from '@/travel/Itinerary';
import { age, compactDuration, dateLabel, minutes, parts, stamp, timing, zone } from '@/travel/timing';

export const origins: Record<Flight['source'], string> = {
  manual: 'Manual entry',
  flighty: 'Flighty',
  byair: 'byAir',
  aerodatabox: 'AeroDataBox',
  flightaware: 'FlightAware',
};

type Leg = Flight | PublicLeg;

function reportsFor(leg: Leg, reports?: FlightActions['reports']) {
  if ('id' in leg) return reports?.[leg.id] ?? [];
  return leg.report ? [leg.report] : [];
}

function StatusLabel({ flight, report }: { flight: Leg; report?: Report }) {
  const status = report?.status ?? 'unknown';
  if (status === 'unknown') return <StatusBadge status={flight.outcome} />;
  return (
    <span className="tf-badges">
      <StatusBadge status={status} />
      {flight.outcome !== 'planned' && outcomes[flight.outcome] !== statusLabels[status] && (
        <StatusBadge status={flight.outcome} />
      )}
    </span>
  );
}

function AvinorCredit() {
  return <a href="https://www.avinor.no/">Flight data from Avinor.</a>;
}

type Moment = ReturnType<typeof timing>;

interface RunwayEvent {
  actual?: string;
  scheduled?: string;
  airport: string;
}

function RunwayTime({
  event,
  side,
  code,
  day,
}: {
  event: RunwayEvent;
  side: 'departure' | 'arrival';
  code: string;
  day?: string;
}) {
  const { actual, scheduled, airport } = event;
  const best = actual ?? scheduled;
  if (!best) return null;
  const leaving = side === 'departure';
  const Icon = leaving ? PlaneTakeoff : PlaneLanding;
  const localCode = actual ? airport : code;
  const local = parts(best, localCode);
  const original =
    scheduled && actual && (minutes(scheduled, actual) !== 0 || airport !== code) && parts(scheduled, code);
  return (
    <div className="tf-runway">
      <span>
        <Icon size={16} aria-hidden /> {leaving ? 'Takeoff' : 'Landing'}
        {airport !== code && ` · ${localCode}`}
      </span>
      <time dateTime={best}>
        {local.time} <small>{zone(best, localCode)}</small>
      </time>
      {local.date !== day && <small>{dateLabel(local.date)}</small>}
      {!actual && <small>Scheduled</small>}
      {scheduled && original && (
        <small>
          Scheduled {airport !== code && `${code} · `}
          {original.date !== local.date && `${dateLabel(original.date)} · `}
          <time dateTime={scheduled}>{original.time} {zone(scheduled, code)}</time>
        </small>
      )}
    </div>
  );
}

function TimeBlock({
  side,
  event,
  gate,
  terminal,
  belt,
  runway,
}: {
  side: 'departure' | 'arrival';
  event: Moment;
  gate?: string;
  terminal?: string;
  belt?: string;
  runway?: RunwayEvent;
}) {
  const { best, revisedCode, code, schedule, basis, trend, difference } = event;
  const local = best && parts(best, revisedCode);
  const place = airport(revisedCode);
  const scheduled = schedule && event.revised && (event.change || code !== revisedCode) && parts(schedule, code);
  return (
    <div className="tf-stop" data-side={side}>
      <Direction side={side} />
      <div className="tf-airport">
        <strong>{revisedCode}</strong>
        {place && <span>{place.name || place.city}</span>}
      </div>
      <div className="tf-stop-info">
        <div className="tf-moment tf-clock" data-change={trend}>
          {best && local ? (
            <>
              <time dateTime={best}>{local.time}</time>
              <b>{zone(best, revisedCode)}</b>
            </>
          ) : (
            <span>Time unknown</span>
          )}
        </div>
        {local && (
          <div className="tf-revision">
            <span className="tf-local-date">{dateLabel(local.date)}</span>
            <span>{basis}</span>
            {difference && <b className="tf-clock" data-change={trend}>{difference}</b>}
            {schedule && scheduled && (
              <span>
                Scheduled{' '}
                <s>
                  {scheduled.date !== local.date && `${dateLabel(scheduled.date)} · `}
                  {scheduled.time} {zone(schedule, code)}
                </s>
              </span>
            )}
          </div>
        )}
      </div>
      {(gate || terminal || belt) && (
        <div className="tf-gate">
          {gate && <b>Gate <strong>{gate}</strong></b>}
          {terminal && <span>Terminal {terminal}</span>}
          {belt && <span><BaggageClaim size={16} aria-hidden /> Belt {belt}</span>}
        </div>
      )}
      {runway && <RunwayTime event={runway} side={side} code={code} day={local ? local.date : undefined} />}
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
  let text: string | undefined;
  switch (report?.status) {
    case 'uncertain':
      text = 'The status is unconfirmed. Check with your airline before changing your plans.';
      break;
    case 'diverted':
      text = flight.divertedTo
        ? `Diverted to ${flight.divertedTo}. Original destination: ${flight.to}.`
        : 'Diversion reported. The new destination is not confirmed.';
      break;
    case 'canceled':
      text = 'Cancellation reported. Contact your airline about rebooking.';
      break;
    case 'delayed':
      if (!report.departure && !report.arrival) text = 'Delay reported. No revised time is available yet.';
      break;
  }
  if (!text && flight.divertedTo) text = `Recorded diversion: ${flight.divertedTo} instead of ${flight.to}.`;
  if (!text) return null;
  return (
    <div className="tf-advisory">
      <AlertTriangle size={18} aria-hidden="true" />
      {text}
    </div>
  );
}

function statusCheck(flight: Flight, provider: Provider | undefined, now: number) {
  if (flight.outcome !== 'planned') return;
  // Regional airport feeds can still be refreshed without a paid provider.
  if (!provider) return { refresh: true };
  if (!supportsUpdates(flight, provider))
    return { refresh: false, hint: `Switch to ${origins[flight.source]} for status updates.` };
  const regional = provider !== 'FlightAware';
  if (!flight.operatingNumber?.trim() && !flight.number.trim())
    return { refresh: regional, hint: `Add a flight number for ${provider} updates.` };
  const opens = start(flight) - statusHours[provider] * 3_600_000;
  if (now < opens) return { refresh: regional };
  return { refresh: true, hint: `No current ${provider} update` };
}

function Reports({
  flight,
  fresh,
  now,
  online,
  hint,
  detail,
}: {
  flight: Leg;
  fresh: Report[];
  now: number;
  online: boolean;
  hint?: string;
  detail?: boolean;
}) {
  const feeds = fresh.filter((r) => r.source !== 'FAA');
  return (
    <div className="tf-sources">
      {!online && <strong>{detail ? 'Offline · Saved data' : 'Offline · Saved information may be out of date.'}</strong>}
      {online && !detail && !feeds.length && hint && <span>{hint}</span>}
      {feeds.map((item, index) => (
        <div key={`${item.source}-${index}`}>
          <div>
            <b><SourceName source={item.source} /></b> ·{' '}
            {detail ? (
              <time dateTime={item.at} title={stamp(item.at, flight.from)}>{age(item.at, now)}</time>
            ) : (
              <>Reported {age(item.at, now)} · <time dateTime={item.at}>{stamp(item.at, flight.from)}</time></>
            )}
          </div>
          <div>
            {!detail && <>Checked <time dateTime={item.fetched}>{stamp(item.fetched, flight.from)}</time></>}
            {feeds.length > 1 && (
              <span>
                {!detail && ' · '}
                {[
                  item.status && statusLabels[item.status],
                  item.terminal && `Terminal ${item.terminal}`,
                  item.gate && `Gate ${item.gate}`,
                  item.arrivalTerminal && `Arrival terminal ${item.arrivalTerminal}`,
                  item.arrivalGate && `Arrival gate ${item.arrivalGate}`,
                  item.belt && `Belt ${item.belt}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            )}
          </div>
          {item.context && <span>{item.context}</span>}
          {item.source === 'Avinor' && <AvinorCredit />}
        </div>
      ))}
      {fresh
        .filter((item) => item.source === 'FAA' && item.context)
        .map((item, index) => (
          <div className="tf-context" key={index}>
            <CircleAlert size={16} aria-hidden="true" />
            <div>
              <b>FAA · Airport conditions</b>
              <p>{item.context}</p>
              {detail ? (
                <time dateTime={item.at}>{stamp(item.at, flight.from)}</time>
              ) : (
                <span>Airport-wide, not this flight’s status. Reported {stamp(item.at, flight.from)}.</span>
              )}
            </div>
          </div>
        ))}
    </div>
  );
}

function Elapsed({ departure, arrival, now, detail }: {
  departure?: string;
  arrival?: string;
  now: number;
  detail?: boolean;
}) {
  if (!departure || !arrival) return null;
  const start = Date.parse(departure);
  const end = Date.parse(arrival);
  if (now <= start || now >= end) return null;
  const elapsed = Math.floor(((now - start) / (end - start)) * 100);
  return (
    <div className="tf-elapsed">
      <span>Estimated time elapsed · {elapsed}%</span>
      {!detail && <span>Clock only, not a position</span>}
      <progress aria-label="Estimated time elapsed" max={100} value={elapsed} />
    </div>
  );
}

export function RouteMap({
  flight,
  report,
  info,
  online,
  now,
}: {
  flight: Flight;
  report?: Report;
  info?: TrackInfo;
  online: boolean;
  now: number;
}) {
  const track = info?.track;
  const destination = flight.divertedTo ?? flight.to;
  const last = info?.state === 'recording' ? track?.paths.at(-1)?.at(-1) : undefined;
  const useTrack = last && (!report?.position || (last[2] ?? 0) > (report.position[2] ?? 0));
  const position = useTrack ? last : report?.position;
  const pointTime = position?.[2];
  const stale = !online || !pointTime || now - pointTime >= 10 * 60_000;
  const routes = useMemo<Route[]>(() => [{
    from: flight.from,
    to: destination,
    paths: track?.paths.some((path) => path.length > 1) ? track.paths : undefined,
    position,
  }], [flight.from, destination, track, position]);
  return (
    <>
      <div className="tf-map-surface">
        <Globe routes={routes} wheelZoom={false} />
      </div>
      {position && (
        <p className="tf-map-caption">
          {stale ? 'Stale position' : 'Last reported position'} · {useTrack ? track?.source : report?.source} ·{' '}
          {pointTime ? stamp(new Date(pointTime).toISOString(), flight.from) : 'Time unknown'}
        </p>
      )}
    </>
  );
}

type BoardProps = Partial<Pick<FlightActions, 'online' | 'refresh' | 'provider'>> & {
  flight: Leg;
  reports?: Report[];
  now: number;
} & ({ detail: true; open?: never } | { detail?: false; open?: () => void });

export function FlightBoard({ flight, reports, now, online = true, refresh, provider, detail, open }: BoardProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const booking = 'id' in flight ? flight : undefined;
  const check = booking && refresh ? statusCheck(booking, provider, now) : undefined;
  const fresh = (reports ?? reportsFor(flight)).filter((r) => expiresAt(r) > now);
  const report = resolve(fresh, now);
  const { gate, terminal, arrivalTerminal, arrivalGate, belt } = report ?? {};
  const departure = timing(flight, report, 'departure');
  const arrival = timing(flight, report, 'arrival');
  const destination = booking?.divertedTo ?? flight.to;
  const route = <RouteName from={flight.from} to={destination} />;
  const km = distanceKm(flight.from, destination);
  const distance = km ? `${Math.round(km).toLocaleString()} km` : undefined;
  const length = blockTime(departure, arrival);
  const status = report?.status;
  const active =
    flight.outcome === 'planned' && !booking?.divertedTo && !arrival.actual && !booking?.landing && !report?.landing &&
    !['arrived', 'landed', 'diverted', 'canceled', 'uncertain'].includes(status ?? '');
  // A past scheduled departure alone is not confirmation that the plane left.
  const left = !!(departure.actual || booking?.takeoff || report?.takeoff || status === 'departed' || status === 'airborne');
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

  async function update() {
    if (!booking || !refresh) return;
    setChecking(true);
    setError('');
    try {
      await refresh(booking);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check this flight.');
    } finally {
      setChecking(false);
    }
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
        </header>
      ) : (
        <header className="tf-banner">
          <div className="tf-id">
            <FlightNumber flight={flight} />
            <time dateTime={flight.date}>{dateLabel(flight.date)}</time>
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
            {metric && (
              <>
                <span>{metric.label}</span>
                <strong>{metric.value}</strong>
              </>
            )}
          </div>
        </header>
      )}
      <div className="tf-body">
        <Advisory flight={flight} report={report} />
        <div className="tf-stops">
          <TimeBlock
            side="departure"
            event={departure}
            gate={gate}
            terminal={terminal}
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
            gate={arrivalGate}
            terminal={arrivalTerminal}
            belt={belt}
            runway={detail ? {
              actual: booking?.landing ?? report?.landing,
              scheduled: booking?.scheduledLanding,
              airport: destination,
            } : undefined}
          />
        </div>
        {!detail && booking && (booking.seat || booking.cabin || aircraft) && (
          <div className="tf-booking">
            {(booking.seat || booking.cabin) && (
              <span>
                <Armchair size={18} aria-hidden />
                {booking.seat && <b>Seat {booking.seat}</b>}
                {booking.cabin && <span>{booking.cabin}</span>}
              </span>
            )}
            {aircraft && (
              <span>
                <Plane size={17} aria-hidden />
                {plane === report && 'Reported '}
                {plane?.aircraft ? 'Aircraft' : 'Registration'}
                <b>{aircraft}</b>
              </span>
            )}
          </div>
        )}
        {active && <Elapsed departure={departure.best} arrival={arrival.best} now={now} detail={detail} />}
        <Reports flight={flight} fresh={fresh} now={now} online={online} hint={check?.hint} detail={detail} />
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <div className="tf-actions">
          {check?.refresh && (
            <button type="button" className="btn quiet" disabled={!online || checking} onClick={update}>
              <RefreshCw className={checking ? 'spin' : undefined} size={16} aria-hidden="true" />
              {checking ? 'Checking' : 'Refresh'}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function RowTime({ event, side, day }: { event: Moment; side: 'departure' | 'arrival'; day: string }) {
  const { best, revisedCode, basis, difference, trend, schedule, code, change } = event;
  const local = best && parts(best, revisedCode);
  const offset = local && local.date !== day ? (Date.parse(local.date) - Date.parse(day)) / 86_400_000 : 0;
  const timezone = best && zone(best, revisedCode);
  return (
    <span className="tf-row-time" data-side={side}>
      <Direction side={side} />
      <span className="tf-row-code">{revisedCode}</span>
      {best && local ? (
        <time
          dateTime={best}
          className="tf-clock"
          data-change={trend}
          title={`${basis} · ${timezone}`}
          aria-label={`${basis} ${local.time} ${timezone}, ${dateLabel(local.date)}`}
        >
          {local.time}
          {offset !== 0 && <sup title={dateLabel(local.date)}>{offset > 0 && '+'}{offset}</sup>}
        </time>
      ) : (
        <small>Time unknown</small>
      )}
      {difference && (
        <small className="tf-clock" data-change={trend}>
          {difference}
          {schedule && change !== 0 && <> · <s>{parts(schedule, code).time}</s></>}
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
  match = false,
  current = false,
}: {
  flight: Leg;
  reports?: Report[];
  now: number;
  open?: () => void;
  match?: boolean;
  current?: boolean;
}) {
  const report = resolve(reports, now);
  const avinor = reports.some((item) => item.source === 'Avinor' && expiresAt(item) > now);
  const departure = timing(flight, report, 'departure');
  const arrival = timing(flight, report, 'arrival');
  const length = blockTime(departure, arrival);
  const showStatus = flight.outcome !== 'planned' || (report?.status && report.status !== 'unknown');
  const Row = open ? 'button' : 'div';
  return (
    <div className={current ? 'tf-row tf-current' : 'tf-row'}>
      <Row
        type={open ? 'button' : undefined}
        onClick={open}
        className={match ? 'tf-leg tf-match' : 'tf-leg'}
        disabled={current || undefined}
        aria-current={current || undefined}
      >
        <FlightDate day={flight.date} />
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
          <RouteName from={flight.from} to={('divertedTo' in flight && flight.divertedTo) || flight.to} />
          <span className="tf-leg-route">
            <RowTime event={departure} side="departure" day={flight.date} />
            <RowTime event={arrival} side="arrival" day={flight.date} />
          </span>
          {report && (
            <span className="tf-leg-update">
              {report.gate && <b>Gate {report.gate}</b>}
              {open ? report.source : <SourceName source={report.source} />} · {age(report.at, now)}
            </span>
          )}
        </span>
        {open && <span className="tf-open-leg">
          {match && 'Review'}
          {current ? (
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
          ) : (
            <ChevronRight size={17} aria-hidden />
          )}
        </span>}
      </Row>
      {avinor && (
        <div className="tf-credit">
          <AvinorCredit />
        </div>
      )}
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
  const stop = ('divertedTo' in from && from.divertedTo) || from.to;
  const changedAirport = stop !== to.from;
  const gap = arrival.best && departure.best ? minutes(arrival.best, departure.best) : undefined;
  const interrupted = [from.outcome, to.outcome, incoming?.status, outgoing?.status].some(
    (s) => s === 'canceled' || s === 'diverted' || s === 'uncertain' || s === 'skipped',
  );
  const overlap = gap !== undefined && gap < 0;
  const length = interrupted
    ? 'Check connection'
    : gap === undefined
      ? 'Time unknown'
      : `${compactDuration(Math.abs(gap))}${overlap ? ' overlap' : ''}`;
  const location = changedAirport ? `from ${stop} to ${to.from}` : `at ${stop}`;
  return (
    <div className={`tf-layover${interrupted || overlap || changedAirport ? ' tf-disrupted' : ''}`}>
      <Timer size={17} aria-hidden="true" />
      <b>{length} {location}</b>
    </div>
  );
}

export function Timeline({
  legs,
  reports,
  now,
  inspect,
  current,
}: Partial<Pick<FlightActions, 'reports' | 'inspect'>> & {
  legs: Leg[];
  now: number;
  current?: string;
}) {
  return (
    <div className="tf-timeline">
      {legs.map((leg, index) => (
        <div key={'id' in leg ? leg.id : index}>
          {index > 0 && <Layover from={legs[index - 1]} to={leg} reports={reports} now={now} />}
          <FlightRow
            flight={leg}
            reports={reportsFor(leg, reports)}
            now={now}
            current={'id' in leg && current === leg.id}
            open={inspect && 'id' in leg ? () => inspect(leg) : undefined}
          />
        </div>
      ))}
    </div>
  );
}
