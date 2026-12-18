import { airlineCode } from '../airline';
import { airport } from '../airports';
import type { PublicLeg } from '../http';
import type { Flight, Report } from '../model';
import { codes } from '../data/airlines.json';
import { americas } from './americas';
import { asia } from './asia';
import { europe } from './europe';

type Assignments = Record<string, string>;
type Directory = Partial<Record<'all' | 'domestic' | 'international', Assignments>>;
const terminals: Record<string, Directory> = { ...americas, ...asia, ...europe };
const carriers: Record<string, number> = codes;

function usualTerminal(flight: Flight, departure: boolean) {
  const stop = airport(departure ? flight.from : flight.to);
  if (!stop) return;
  const directory = terminals[stop.code];
  if (!directory) return;
  let assignments = directory.all;
  if (!assignments) {
    const other = airport(departure ? flight.to : flight.from);
    if (!other?.country) return;
    assignments = stop.country === other.country ? directory.domestic : directory.international;
  }
  if (!assignments) return;

  // A known codeshare must never fall back to the marketing carrier's terminal.
  const operating = flight.operatingNumber?.trim();
  const carrier = operating
    ? airlineCode(operating) ?? operating.toUpperCase()
    : airlineCode(flight.number.trim()) ?? flight.airline?.trim().toUpperCase();
  if (!carrier) return;
  if (carrier.length === 2) return assignments[carrier];
  const alias = carriers[carrier];
  if (alias === undefined) return;
  for (const iata in assignments) {
    if (carriers[iata] === alias) return assignments[iata];
  }
}

export function terminalFor(
  booking: Flight | PublicLeg,
  side: 'departure' | 'arrival',
  report: Report | undefined,
  active: boolean,
) {
  const departure = side === 'departure';
  if (!departure && (booking.divertedTo || report?.status === 'diverted')) return;
  const live = (departure ? report?.terminal : report?.arrivalTerminal)?.trim();
  const scheduled = (departure ? booking.departureTerminal : booking.arrivalTerminal)?.trim();
  const value = live || scheduled || (active && 'number' in booking && usualTerminal(booking, departure));
  if (!value) return;
  const label = /\bterminal\b/i.test(value) ? value : `Terminal ${value.replace(/^T\s*(?=\d)/i, '')}`;
  return { label, source: live ? 'Live' : scheduled ? 'Scheduled' : 'Usual' };
}
