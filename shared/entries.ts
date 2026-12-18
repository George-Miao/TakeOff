import { airport } from './airports';
import type { Flight } from './model';

export function matches(f: Flight, filter: string) {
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

export function words(value: string) {
  const folded = value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  return folded.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function searchText(f: Flight) {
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
    f.outcome === 'flown' ? 'arrived' : f.outcome,
    f.notes,
  ];
  for (const code of [f.from, f.to, f.divertedTo]) {
    if (!code) continue;
    const place = airport(code);
    fields.push(code, place?.city, place?.name, place?.country);
  }
  return words(fields.join(' '));
}
