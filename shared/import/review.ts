import type { Flight } from '../model';
import { events, fields, type EventKey } from './csv';
import type { Candidate } from './flight';

export type Detail = keyof typeof fields | EventKey | 'outcome';
const eventKeys = new Set<string>(events.map(([key]) => key));
const details: Detail[] = [
  ...(Object.keys(fields) as (keyof typeof fields)[]),
  ...events.map(([key]) => key),
  'outcome',
];

function numberKey(number: string) {
  return number
    .toUpperCase()
    .replace(/[\s*-]/g, '')
    .replace(/^([A-Z]{3}|[A-Z0-9]{2})0+(?=\d)/, '$1');
}

function differences(a: Flight, b: Flight) {
  return details.filter((key) => {
    const first = a[key] || '';
    const second = b[key] || '';
    if (first === second) return false;
    if (key === 'number' || key === 'operatingNumber') return numberKey(first) !== numberKey(second);
    if (eventKeys.has(key)) return Date.parse(first) !== Date.parse(second);
    return true;
  });
}

interface Reference {
  flight: Flight;
  row?: number;
}
interface Match extends Reference {
  reason: string;
  changed: Detail[];
}
interface Checked extends Candidate {
  matches: Match[];
  duplicate?: Reference;
}

function reason(a: Flight, b: Flight) {
  if (a.date !== b.date || a.from !== b.from || (a.to !== b.to && !a.divertedTo && !b.divertedTo))
    return 'Same export ID';
  const one = numberKey(a.number);
  const two = numberKey(b.number);
  if (one && one === two) return 'Same flight';
  if (
    (a.operatingNumber && [two, numberKey(b.operatingNumber ?? '')].includes(numberKey(a.operatingNumber))) ||
    (b.operatingNumber && one === numberKey(b.operatingNumber))
  )
    return 'Operating flight matches';
  if (one && two && (!a.departure || !b.departure || Date.parse(a.departure) === Date.parse(b.departure)))
    return 'Possible codeshare';
  return 'Same route and date';
}

// Source IDs are hints, not primary keys. A user edit, an ID reused across legs,
// or the same service marketed under two numbers always requires a decision.
export function compare(candidates: Candidate[], saved: Flight[]): Checked[] {
  const index = new Map<string, Reference[]>();
  function keys(f: Flight, codeshareId?: string) {
    const route = `${f.date}/${f.from}/`;
    const keys = [route + f.to];
    if (f.divertedTo && f.divertedTo !== f.to) keys.push(route + f.divertedTo);
    if (f.sourceId) keys.push(`${f.source}/${f.sourceId}`);
    if (codeshareId && codeshareId !== f.sourceId) keys.push(`${f.source}/${codeshareId}`);
    return keys;
  }
  function register(entry: Reference, keys: string[]) {
    for (const key of keys) {
      const matches = index.get(key);
      if (matches) matches.push(entry);
      else index.set(key, [entry]);
    }
  }
  for (const flight of saved) register({ flight }, keys(flight));
  return candidates.map((candidate) => {
    const { flight, input } = candidate;
    const record: Checked = { ...candidate, matches: [] };
    if (!flight) return record;
    const hints = keys(flight, input.codeshareId);
    const seen = new Set<Reference>();
    for (const key of hints) {
      const matches = index.get(key);
      if (!matches) continue;
      for (const match of matches) {
        if (seen.has(match)) continue;
        seen.add(match);
        const changed = differences(match.flight, flight);
        if (!changed.length) {
          record.duplicate = match;
          record.matches = [];
          return record;
        }
        record.matches.push({ ...match, reason: reason(match.flight, flight), changed });
      }
    }
    register({ flight, row: input.row }, hints);
    return record;
  });
}

// Retain the exact version the user chose to replace. Background sync can change
// the logbook while this dialog is open, invalidating an earlier comparison.
export type Choice = 'skip' | 'add' | Flight;
export interface Preview extends Checked {
  selected?: Flight;
  skipped?: string;
  attention: boolean;
}

export function planImport(records: Checked[], choices: ReadonlyMap<number, Choice>) {
  const flights: Flight[] = [];
  const updated = new Set<string>();
  let attention = 0;
  const rows = records.map((record): Preview => {
    const { input, flight, excluded, errors, duplicate, matches, notices } = record;
    const choice = choices.get(input.row);
    const result: Preview = { ...record, attention: false };
    if (excluded) {
      result.skipped = excluded;
      result.attention = !!input.broken || !input.ownership || input.ownership === 'mine';
    } else if (!flight) {
      result.skipped = errors.join(' ');
      result.attention = true;
    } else if (duplicate) {
      result.skipped = duplicate.row ? `Repeat of row ${duplicate.row}.` : 'Already in your logbook.';
    } else if (choice === 'skip') {
      result.skipped = 'Excluded from this import.';
    } else if (typeof choice === 'object') {
      const target = matches.find((match) => !match.row && match.flight.id === choice.id)?.flight;
      if (
        !target ||
        differences(target, choice).length ||
        target.source !== choice.source ||
        target.sourceId !== choice.sourceId ||
        target.tripId !== choice.tripId ||
        target.hidden !== choice.hidden ||
        target.muted !== choice.muted ||
        target.checkFrequency !== choice.checkFrequency
      ) {
        result.skipped = 'Your logbook changed. Compare the saved flight again before updating.';
        result.attention = true;
      } else if (updated.has(target.id)) {
        result.skipped = 'Another row already updates this saved flight. Choose one row to use.';
        result.attention = true;
      } else {
        const { id, tripId, hidden, muted, checkFrequency } = target;
        result.selected = { ...flight, id, tripId, hidden, muted, checkFrequency };
        updated.add(id);
      }
    } else if (!choice && (matches.length || notices.length)) {
      const match = matches[0];
      result.skipped = match
        ? `${match.reason} in ${match.row ? `row ${match.row}` : 'your logbook'}. Compare before adding.`
        : notices.join(' ');
      result.attention = true;
    } else if (!choice && flight.outcome === 'planned') {
      result.skipped = 'Not yet finished. Include as an upcoming flight if it is yours.';
    } else {
      result.selected = flight;
    }
    if (result.attention) attention++;
    if (result.selected) flights.push(result.selected);
    return result;
  });
  return { rows, flights, attention, updates: updated.size };
}
