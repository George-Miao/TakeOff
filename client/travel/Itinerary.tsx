import { ArrowDownRight, ArrowRight, ArrowUpRight, Plane } from 'lucide-react';
import { airport } from '@shared/airports';
import type { PublicLeg } from '@shared/http';
import type { Flight, Status } from '@shared/model';
import { StatusBadge, type StatusTone } from '@/components/StatusBadge';
import { dateLabel } from '@/travel/timing';
import { airlineCode } from '@shared/airline';
import { codes, names, side } from '@shared/data/airlines.json';
import '@/travel/itinerary.css';

export const statusLabels: Record<Status, string> = {
  unknown: 'Unknown',
  scheduled: 'Scheduled',
  boarding: 'Boarding',
  delayed: 'Delayed',
  departed: 'Departed',
  airborne: 'Airborne',
  landed: 'Landed',
  arrived: 'Arrived',
  diverted: 'Diverted',
  canceled: 'Canceled',
  uncertain: 'Unconfirmed',
};

export const outcomes: Record<Flight['outcome'], string> = {
  planned: 'Planned',
  flown: statusLabels.arrived,
  review: 'Review',
  canceled: 'Canceled',
  skipped: 'Skipped',
};

const labels = { ...statusLabels, ...outcomes };

const tones: Record<keyof typeof labels, StatusTone> = {
  unknown: 'neutral',
  skipped: 'neutral',
  planned: 'information',
  scheduled: 'information',
  departed: 'accent',
  airborne: 'accent',
  arrived: 'positive',
  flown: 'positive',
  boarding: 'positive',
  landed: 'positive',
  uncertain: 'warning',
  review: 'warning',
  delayed: 'danger',
  canceled: 'danger',
  diverted: 'discovery',
};

export function FlightStatus({ status }: { status: keyof typeof labels }) {
  return <StatusBadge label={labels[status]} tone={tones[status]} />;
}

export function RouteName({ from, to }: { from: string; to: string }) {
  const origin = airport(from)?.city;
  const destination = airport(to)?.city;
  const sameCity = origin === destination;
  return (
    <span className="tf-route-name">
      {sameCity || !origin ? <abbr>{from}</abbr> : origin} <ArrowRight role="img" aria-label="to" />{' '}
      {sameCity || !destination ? <abbr>{to}</abbr> : destination}
    </span>
  );
}

export function Direction({ side }: { side: 'departure' | 'arrival' }) {
  const Icon = side === 'departure' ? ArrowUpRight : ArrowDownRight;
  return <Icon className="tf-direction" role="img" aria-label={side} strokeWidth={2.8} />;
}

const marks: Record<string, number> = codes;

function AirlineMark({ index, decorative }: { index: number | undefined; decorative: boolean }) {
  if (index === undefined) return <Plane aria-hidden size={15} />;
  const name = names[index];
  return (
    <span
      className="tf-logo"
      role={name ? 'img' : undefined}
      aria-label={name}
      aria-hidden={!name || decorative}
      title={name}
      style={{
        backgroundSize: `${side * 100}%`,
        backgroundPosition: `${(index % side) * 100 / (side - 1)}% ${Math.floor(index / side) * 100 / (side - 1)}%`,
      }}
    />
  );
}

export function Carrier({ flight }: { flight: Flight }) {
  const airline = flight.airline?.trim();
  const code = airline?.toUpperCase();
  const designator = marks[airlineCode(flight.number.trim()) ?? ''];
  // Only reuse a number's mark for a named carrier when the two agree.
  const index = code && code !== names[designator]?.toUpperCase() ? marks[code] : designator;
  return (
    <>
      <AirlineMark index={index} decorative />
      {names[index] || airline || 'Flight'}
    </>
  );
}

export function FlightNumber({ flight, compact }: { flight: Flight | PublicLeg; compact?: boolean }) {
  const shared = !('number' in flight);
  const number = shared ? '' : flight.number.trim();
  const airline = flight.airline?.trim();
  if (shared && !airline) return null;
  // On a codeshare the mark belongs to the displayed number, not the operating flight.
  const code = airlineCode(number);
  const caption = !compact && number && airline?.toUpperCase() !== code ? airline : undefined;
  const index = marks[code ?? airline?.toUpperCase() ?? ''];
  const name = names[index];
  return (
    <span className="tf-number">
      <AirlineMark index={index} decorative={!!caption || !number} />
      <b className={number ? 'tf-designator' : undefined}>
        {shared ? name || airline : number || airline || 'No number'}
      </b>
      {caption && <span className="tf-airline-name">{caption}</span>}
    </span>
  );
}

const month = new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' });

export function FlightDate({ day }: { day: string }) {
  return (
    <time className="tf-calendar" dateTime={day} aria-label={dateLabel(day)}>
      <span>{month.format(Date.parse(day))}</span>
      <b>{Number(day.slice(8))}</b>
      {day.slice(0, 4)}
    </time>
  );
}
