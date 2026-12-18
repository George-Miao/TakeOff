import Papa from 'papaparse';
import { parseCsv } from '@shared/import/csv';
import { readFlight } from '@shared/import/flight';
import { compare, planImport } from '@shared/import/review';
import { id, now } from './fixtures';

// Keep the original provider headings. Fields omitted by an individual row become empty cells.
export function csv(...rows: Record<string, string>[]) {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return Papa.unparse(rows, { columns });
}

export function candidates(text: string) {
  return parseCsv(text).map((input) => readFlight({ ...input, id: id(800 + input.row) }, now));
}

export const diverted = {
  Date: '2025-08-14', Airline: 'BA', Flight: '4682', From: 'SFO', To: 'JFK',
  'Flight Flighty ID': 'coast-14', 'Operating Flight Number': 'AA 16', 'Diverted To': 'ORD',
  'Gate Departure (Scheduled)': '2025-08-14 08:00', 'Gate Arrival (Scheduled)': '2025-08-14 16:30',
  'Take off (Scheduled)': '2025-08-14 08:16', 'Landing (Scheduled)': '2025-08-14 16:15',
  'Gate Departure (Actual)': '2025-08-14 08:12', 'Gate Arrival (Actual)': '2025-08-14 14:42',
  'Take off (Actual)': '2025-08-14 08:31', 'Landing (Actual)': '2025-08-14 14:28',
  'Terminal Departure (Scheduled)': '1', 'Terminal Arrival (Scheduled)': '8',
  'Departure Gate': 'B24', 'Arrival Gate': 'K7',
  'Aircraft Type Name': 'Airbus A321', 'Tail Number': 'N321EX', Seat: '12F', 'Cabin Class': 'Economy',
  Notes: 'Clear view of the bay, then storms over the Midwest.\r\nCrew announced "Chicago instead of New York".',
};
export const dateOnly = { Date: '2024-03-20', Airline: 'NH', Flight: '', From: 'HND', To: 'CTS' };
export const canceled = { Date: '2025-09-21', Airline: 'LH', Flight: '400', From: 'FRA', To: 'JFK', Canceled: 'yes' };
export const upcoming = {
  Date: '2026-09-01', Airline: 'AF', Flight: '006', From: 'CDG', To: 'JFK',
  'Gate Departure (Scheduled)': '2026-09-01 14:10', 'Gate Arrival (Scheduled)': '2026-09-01 16:30',
};
export const invalidDate = { Date: '2025-02-29', Airline: 'BA', Flight: '304', From: 'LHR', To: 'CDG' };
export const ambiguous = {
  Date: '2025-11-02', Airline: 'AA', Flight: '171', From: 'JFK', To: 'LAX',
  'Gate Departure (Scheduled)': '2025-11-02 01:30',
};
export const missingFields = { ...invalidDate, From: 'XXXXX', To: '', Status: 'Diverted', Canceled: 'maybe' };
export const flighty = csv(diverted, dateOnly, canceled, upcoming, invalidDate, dateOnly);

export const byAir = [
  'Flight Code,Departure Airport Code,Arrival Airport Code,Ownership,byAir Flight ID,byAir Codeshare ID,Scheduled Departure,Scheduled Arrival,Actual Departure,Actual Arrival,Status',
  'NH*106,HND,LAX,mine,2109,0,2025-06-03 00:30,2025-06-02 18:30,2025-06-03 00:55,2025-06-02 18:49,',
  'NH105,LAX,HND,mine,2110,0,,,2025-06-12 00:40,2025-06-13 04:55,',
  'JL913,HND,OKA,,0,0,2025-08-11 10:45,2025-08-11 13:25,,,',
  'JL914,OKA,HND,friend,0,0,2025-08-15 14:30,2025-08-15 17:00,,,',
  'KE717,ICN,NRT,mine,3150,0,2026-10-04 18:00,2026-10-04 20:20,,,Cancelled',
  'KE718,NRT,ICN,mine,3151,0,2026-10-05 20:10,2026-10-05 22:45,,,',
].join('\n');

export const byAirLegacy = [
  'Flight Date;Flight Code;Departure Airport Code;Arrival Airport Code;Departure Time;Arrival Time;Seat Number;Seat Class;Ownership',
  '2025-03-08;AA2;LAX;JFK;21:00;06:00;4A;Business;mine',
  '2025-06-03;NH106;HND;LAX;00:30;18:30;25F;Economy;mine',
  '2025-06-12;NH105;LAX;HND;00:40;04:55;18K;Economy;mine',
  '2025-06-18;JL913;HND;OKA;10:45;13:25;12A;Economy;mine',
  '2025-06-20;JL914;OKA;HND;;17:00;14F;Economy;mine',
].join('\n');

const booked = {
  Date: '2025-02-12', Airline: 'BA', Flight: '117', From: 'LHR', To: 'JFK',
  'Flight Flighty ID': 'west-117', 'Gate Departure (Scheduled)': '2025-02-12 08:20',
  Seat: '9A', Notes: 'Window requested',
};
export const revised = {
  ...booked, Seat: '11K', Notes: '', 'Gate Departure (Scheduled)': '2025-02-12 08:45',
  'Gate Arrival (Actual)': '2025-02-12 11:49',
};
const [original] = planImport(compare(candidates(csv(booked)), []), new Map()).flights;
export const saved = { ...original, id: id(705), tripId: id(706), hidden: true, muted: true };
export const competingUpdates = csv(revised, { ...revised, Seat: '14F', Notes: 'Seat changed at boarding' });
export const repeats = csv(booked, dateOnly, dateOnly);
export const codeshares = [
  'Flight Code,Departure Airport Code,Arrival Airport Code,Ownership,Scheduled Departure,Operating Flight Code,byAir Flight ID,byAir Codeshare ID',
  'BA117,LHR,JFK,mine,2025-02-12 08:20,,4100,0',
  'AA6931,LHR,JFK,mine,2025-02-12 08:20,,4101,4100',
  'IB4613,LHR,JFK,mine,2025-02-12 08:20,BA117,4102,4100',
  'BA173,LHR,JFK,mine,2025-02-12 11:15,,4103,0',
  'BA118,JFK,LHR,mine,2025-02-17 18:30,,4100,0',
].join('\n');

export const exclusions = [
  'Date,Airline,Flight,From,To,Ownership,Flight Flighty ID,Notes',
  '2025-03-04,LH,401,JFK,FRA,friend,4,',
  `2025-03-09,LH,402,FRA,EWR,mine,${'x'.repeat(131)},`,
  '2025-03-14,LH,403,EWR,FRA,mine,6,First leg, window seat',
  '2025-03-15,LH,404,FRA,JFK,mine,7,"Missing end quote',
].join('\n');
