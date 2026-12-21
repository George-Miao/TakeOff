import { expect, test } from 'bun:test';
import { matches, reportFor } from '../server/provider/flightaware/flights';

const date = '2026-11-01';
const now = Date.parse('2026-11-02T14:00:00Z');
const query = { date, number: 'BA1500' };
const live = {
  ident: 'AAL100',
  ident_iata: 'AA0100',
  ident_icao: 'AAL100',
  codeshares_iata: ['BA01500'],
  codeshares: ['BAW1500'],
  origin: { code: 'KJFK', code_iata: 'JFK', timezone: null },
  destination: { code: 'EGLL', code_iata: null, code_icao: 'EGLL' },
  scheduled_out: '2026-11-02T04:55:00Z',
  scheduled_off: '2026-11-02T05:10:00Z',
  scheduled_on: '2026-11-02T11:50:00Z',
  scheduled_in: '2026-11-02T12:00:00Z',
};

test('a live codeshare keeps the scheduled local day even when the gate departure crosses midnight', () => {
  const arrived = {
    ...live,
    fa_flight_id: 'airline-record',
    status: 'Arrived / Delayed',
    estimated_out: '2026-11-02T05:12:00Z',
    actual_out: '2026-11-02T05:15:00Z',
    actual_off: '2026-11-02T05:25:00Z',
    actual_on: '2026-11-02T12:08:00Z',
    actual_in: '2026-11-02T12:20:00Z',
    gate_origin: 'A9',
    gate_destination: 'B4',
    terminal_origin: '8',
    terminal_destination: '3',
    baggage_claim: '5',
    aircraft_type: 'B772',
    registration: 'N123AB',
    atc_ident: 'AAL1Q',
  };
  const [match] = matches([arrived], query, now, false);
  expect(match.flight).toEqual({
    id: expect.any(String),
    source: 'flightaware',
    outcome: 'planned',
    date,
    number: 'BA1500',
    operatingNumber: 'AA100',
    from: 'JFK',
    to: 'LHR',
    departure: '2026-11-02T04:55:00.000Z',
    arrival: '2026-11-02T12:00:00.000Z',
    scheduledTakeoff: '2026-11-02T05:10:00.000Z',
    scheduledLanding: '2026-11-02T11:50:00.000Z',
  });
  expect(match.report).toMatchObject({
    source: 'FlightAware',
    at: '2026-11-02T14:00:00.000Z',
    fetched: '2026-11-02T14:00:00.000Z',
    validUntil: '2026-11-02T20:00:00.000Z',
    status: 'arrived',
    departure: '2026-11-02T05:15:00.000Z',
    actualDeparture: '2026-11-02T05:15:00.000Z',
    takeoff: '2026-11-02T05:25:00.000Z',
    landing: '2026-11-02T12:08:00.000Z',
    actualArrival: '2026-11-02T12:20:00.000Z',
    gate: 'A9',
    arrivalGate: 'B4',
    terminal: '8',
    arrivalTerminal: '3',
    belt: '5',
    aircraft: 'B772',
    registration: 'N123AB',
    callSign: 'AAL1Q',
  });
});

test('published codeshares retain both occurrences of a repeated local hour but never supply live data', () => {
  const first = {
    ident: 'BAW1500',
    ident_iata: 'BA1500',
    actual_ident: 'AAL100',
    actual_ident_iata: 'AA0100',
    origin: 'KJFK',
    origin_iata: 'JFK',
    destination: 'EGLL',
    scheduled_out: '2026-11-01T05:30:00Z',
    scheduled_in: '2026-11-01T12:20:00Z',
    aircraft_type: 'B789',
    terminal_origin: '8',
    terminal_destination: '3',
    fa_flight_id: null,
  };
  const second = { ...first, scheduled_out: '2026-11-01T06:30:00Z' };
  const route = { date, from: 'KJFK', to: 'LHR' };
  const items = matches([second, first, { ...first, destination: 'CDG' }, first], route, now, true);
  expect(items.map(({ flight }) => flight.departure)).toEqual([
    '2026-11-01T05:30:00.000Z',
    '2026-11-01T06:30:00.000Z',
  ]);
  expect(items[0].flight).toMatchObject({
    number: 'BA1500', operatingNumber: 'AA100', aircraft: 'B789', departureTerminal: '8', arrivalTerminal: '3',
  });
  expect(items[0].flight.id).not.toBe(items[1].flight.id);
  expect(items[0].report).toBeUndefined();
  expect(matches([first], { date, number: 'AAL100' }, now, true)[0].flight.number).toBe('AAL100');
});

test('an explicit origin zone can date a runway-only plan without promoting runway times to gate times', () => {
  const row = {
    ...live,
    origin: { code: 'ZZZZ', timezone: 'Asia/Kathmandu' },
    scheduled_out: null,
    scheduled_off: '2026-10-31T18:30:00Z',
    estimated_off: '2026-10-31T18:55:00Z',
    estimated_in: '2026-11-02T12:20:00Z',
    actual_in: '2026-11-02T14:30:00Z',
    status: 'Scheduled / Delayed',
  };
  const invalid = [
    null,
    { ...row, blocked: true },
    { ...row, position_only: true },
    { ...row, destination: null },
    { ...row, codeshares: null },
    { ...row, scheduled_off: null },
    { ...row, scheduled_off: '2026-11-01T05:30:00' },
    { ...row, origin: { code: 'ZZZZ', timezone: 'invalid' } },
    { ...row, origin: { code: 'ZZZZ', timezone: 'UTC' } },
  ];
  const byIcao = { date, number: 'BAW1500' };
  expect(matches(invalid, byIcao, now, false)).toEqual([]);
  const [{ flight, report }] = matches([row], byIcao, now, false);
  expect(flight.departure).toBeUndefined();
  expect(flight.scheduledTakeoff).toBe('2026-10-31T18:30:00.000Z');
  expect(report).toMatchObject({ status: 'delayed', arrival: '2026-11-02T12:20:00.000Z' });
  expect(report?.departure).toBeUndefined();
  expect(report?.takeoff).toBeUndefined();
  expect(report?.actualArrival).toBeUndefined();
});

test('tracking loss, cancellation and diversion have different meanings even after scheduled arrival', () => {
  function status(fields: object) {
    return matches([{ ...live, ...fields }], query, now, false)[0].report?.status;
  }
  expect(status({ status: 'Scheduled', cancelled: true })).toBe('uncertain');
  expect(status({ status: 'Cancelled' })).toBe('canceled');
  expect(status({ status: 'Arrived', diverted: true })).toBe('diverted');
  expect(status({ status: 'En Route / Delayed' })).toBe('airborne');
  expect(status({ status: null })).toBe('unknown');
});

test('coincident legs with distinct service IDs remain ambiguous rather than choosing the first gate', () => {
  const first = { ...live, fa_flight_id: 'AAL100-one', gate_origin: 'A1' };
  const second = { ...live, fa_flight_id: 'AAL100-two', gate_origin: 'A2' };
  const items = matches([first, second, first], { date, number: 'AA100' }, now, false);
  expect(items.map(({ report }) => report?.gate)).toEqual(['A1', 'A2']);
  expect(() => reportFor(items, items[0].flight)).toThrow(/multiple/i);
});

test('refresh requires the saved operator, route and day and resolves repeated legs by scheduled instant', () => {
  const [booked] = matches([live], query, now, false);
  const saved = { ...booked.flight, from: 'KJFK', departure: '2026-11-01T23:55:00-05:00' };
  const earlier = { ...live, scheduled_out: '2026-11-02T03:30:00Z', gate_origin: 'A1' };
  const items = matches(
    [earlier, { ...live, gate_origin: 'A2' }, { ...live, destination: { code: 'LFPG' } }],
    { date, number: 'AA100' },
    now,
    false,
  );
  expect(reportFor(items, saved)?.gate).toBe('A2');
  expect(reportFor(items, { ...saved, operatingNumber: 'UA100' })).toBeUndefined();
  expect(reportFor(items, { ...saved, date: '2026-11-02' })).toBeUndefined();
  expect(reportFor(items, { ...saved, to: 'SFO' })).toBeUndefined();
  expect(reportFor(items.slice(0, 1), saved)).toBeUndefined();
  expect(() => reportFor(items, { ...saved, departure: undefined })).toThrow(/multiple/i);
});
