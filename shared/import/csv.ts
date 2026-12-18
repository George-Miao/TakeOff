import Papa from 'papaparse';
import { v4 as uuid } from 'uuid';
import { airlineCode } from '../airline';

export type Source = 'flighty' | 'byair';
export const appNames = { flighty: 'Flighty', byair: 'byAir' };

export const events = [
  ['departure', 'Scheduled gate departure', 'from'],
  ['scheduledTakeoff', 'Scheduled takeoff', 'from'],
  ['scheduledLanding', 'Scheduled landing', 'to'],
  ['arrival', 'Scheduled gate arrival', 'to'],
  ['actualDeparture', 'Actual gate departure', 'from'],
  ['takeoff', 'Actual takeoff', 'from'],
  ['landing', 'Actual landing', 'destination'],
  ['actualArrival', 'Actual gate arrival', 'destination'],
] as const;
export type EventKey = (typeof events)[number][0];

export const fields = {
  date: 'Departure date',
  number: 'Flight number',
  from: 'From',
  to: 'To',
  divertedTo: 'Diverted to',
  airline: 'Airline',
  operatingNumber: 'Operating flight',
  departureTerminal: 'Departure terminal',
  arrivalTerminal: 'Arrival terminal',
  departureGate: 'Departure gate',
  arrivalGate: 'Arrival gate',
  aircraft: 'Aircraft',
  registration: 'Registration',
  seat: 'Seat',
  cabin: 'Cabin',
  notes: 'Notes',
};
export const details = [
  'airline', 'operatingNumber', 'departureTerminal', 'arrivalTerminal', 'departureGate', 'arrivalGate',
  'aircraft', 'registration', 'seat', 'cabin', 'notes',
] as const;
export type Values = Record<keyof typeof fields | EventKey | 'canceled', string>;
export interface CsvRow {
  row: number;
  id: string;
  source: Source;
  sourceId?: string;
  codeshareId?: string;
  ownership?: string;
  broken?: string;
  values: Values;
}

const header = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
// byAir exports an absent ID as 0, not as a shared flight identifier.
const byAirId = (value: string) => (value && value !== '0' ? value : undefined);
export const cleanNumber = (value: string) => value.toUpperCase().replace(/[\s*]/g, '');

export function parseCsv(text: string): CsvRow[] {
  if (text.includes('\0')) throw new Error('Export a UTF-8 CSV, not a spreadsheet or a zip file.');
  const start = text.trimStart();
  const delimiter = start.match(/[,;\t]/)?.[0] ?? ',';
  const { data, errors } = Papa.parse<string[]>(start, { delimiter });
  const heads = data[0];
  if (!heads?.some((cell) => cell.trim()))
    throw new Error('The CSV is empty. Choose a file with a header and flight rows.');
  const columns = new Map<string, number>();
  for (const [i, label] of heads.entries()) {
    const key = header(label);
    if (!key) continue;
    if (columns.has(key)) throw new Error(`The column “${label}” appears twice. Keep one copy and try again.`);
    columns.set(key, i);
  }
  const has = (...labels: string[]) => labels.some((label) => columns.has(header(label)));
  let source: Source;
  if (
    has('Departure Airport Code') &&
    has('Arrival Airport Code') &&
    has('Flight Date', 'Scheduled Departure', 'Actual Departure')
  ) {
    source = 'byair';
  } else if (
    has('From') &&
    has('To') &&
    has('Date', 'Gate Departure (Scheduled)', 'Gate Departure (Actual)') &&
    has('Airline', 'Flight', 'Flight Flighty ID', 'Gate Departure (Scheduled)')
  ) {
    source = 'flighty';
  } else {
    throw new Error('Header not recognized. Use the original Flighty or byAir CSV with its English column names.');
  }
  const broken = new Map<number, string>();
  for (const error of errors) {
    if (!error.row) throw new Error(`Check the CSV header: ${error.message}`);
    broken.set(error.row, `${error.message}. Fix the quoting in the CSV and try again.`);
  }

  const flighty = source === 'flighty';
  const rows: CsvRow[] = [];
  for (let i = 1; i < data.length; i++) {
    const cells = data[i];
    if (!cells.some((cell) => cell.trim()) && !broken.has(i)) continue;
    const read = (...labels: string[]) => {
      for (const label of labels) {
        const index = columns.get(header(label));
        if (index !== undefined && cells[index]?.trim()) return cells[index].trim();
      }
      return '';
    };
    const code = cleanNumber(flighty ? read('Flight', 'Flight Number') : read('Flight Code'));
    const airline = read('Airline') || (!flighty && airlineCode(code)) || '';
    const number =
      flighty && /^[a-z0-9]{2,3}$/i.test(airline) && /^\d+[A-Z]?$/.test(code)
        ? airline.toUpperCase() + code
        : code;
    const status = read('Status', 'Flight Status').toLowerCase();
    const codeshareId = flighty ? undefined : byAirId(read('byAir Codeshare ID'));
    const sourceId = flighty
      ? read('Flight Flighty ID', 'Flighty Flight ID', 'Flighty ID')
      : byAirId(read('byAir Flight ID'));
    const widthError =
      cells.length === heads.length
        ? undefined
        : `Expected ${heads.length} columns, found ${cells.length}. Check missing cells and quote text containing commas.`;
    rows.push({
      row: i + 1,
      id: uuid(),
      source,
      sourceId: sourceId || codeshareId,
      codeshareId,
      ownership: flighty && !has('Ownership') ? undefined : read('Ownership').toLowerCase(),
      broken: broken.get(i) ?? widthError,
      values: {
        date: read(flighty ? 'Date' : 'Flight Date'),
        number,
        airline,
        from: read(flighty ? 'From' : 'Departure Airport Code').toUpperCase(),
        to: read(flighty ? 'To' : 'Arrival Airport Code').toUpperCase(),
        divertedTo:
          read('Diverted To', 'Diverted To Airport Code').toUpperCase() || (status === 'diverted' ? '?' : ''),
        canceled: /^cancelled$|^canceled$/.test(status) ? 'true' : read('Canceled', 'Cancelled').toLowerCase(),
        departure: read('Gate Departure (Scheduled)', 'Scheduled Departure', 'Departure Time'),
        arrival: read('Gate Arrival (Scheduled)', 'Scheduled Arrival', 'Arrival Time'),
        actualDeparture: read('Gate Departure (Actual)', 'Actual Departure'),
        actualArrival: read('Gate Arrival (Actual)', 'Actual Arrival'),
        scheduledTakeoff: read('Take off (Scheduled)', 'Scheduled Takeoff'),
        scheduledLanding: read('Landing (Scheduled)', 'Scheduled Landing'),
        takeoff: read('Take off (Actual)', 'Actual Takeoff'),
        landing: read('Landing (Actual)', 'Actual Landing'),
        operatingNumber: cleanNumber(read('Operating Flight Number', 'Operating Flight', 'Operating Flight Code')),
        departureTerminal: read(
          'Scheduled Departure Terminal', 'Terminal Departure (Scheduled)', 'Departure Terminal (Scheduled)',
          'Departure Terminal', 'Terminal Departure', 'Departure Airport Terminal', 'From Terminal',
        ),
        arrivalTerminal: read(
          'Scheduled Arrival Terminal', 'Terminal Arrival (Scheduled)', 'Arrival Terminal (Scheduled)',
          'Arrival Terminal', 'Terminal Arrival', 'Arrival Airport Terminal', 'To Terminal',
        ),
        departureGate: read('Departure Gate', 'Departure Gate Number'),
        arrivalGate: read('Arrival Gate', 'Arrival Gate Number'),
        aircraft: read('Aircraft Type Name', 'Aircraft Type', 'Aircraft'),
        registration: read('Tail Number', 'Registration'),
        seat: read('Seat', 'Seat Number'),
        cabin: read('Cabin Class', 'Seat Class'),
        notes: read('Notes'),
      },
    });
  }
  if (!rows.length) throw new Error('The export has a header but no flight rows. Choose an export with flights.');
  return rows;
}
