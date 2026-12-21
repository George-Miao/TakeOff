import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { createAero } from '../server/provider/aerodatabox';
import type { Connection } from '../server/provider/aerodatabox/rapid';
import type { Flight } from '../shared/model';

const date = '2026-12-31';
const id = '78f6722b-45ee-4d55-bf3f-14e2f3d508a9';
const flight: Flight = {
  id,
  date,
  number: 'BA1500',
  operatingNumber: 'AA100',
  from: 'JFK',
  to: 'LHR',
  source: 'manual',
  outcome: 'planned',
  departure: '2026-12-31T23:30:00-05:00',
  arrival: '2027-01-01T11:15:00Z',
};
const dep = {
  airport: { iata: 'JFK', icao: 'KJFK' },
  quality: ['Basic', 'Live'],
  terminal: '8',
  gate: 'A3',
  scheduledTime: { utc: '2027-01-01 04:30Z', local: '2026-12-31 23:30-05:00' },
  revisedTime: { utc: '2027-01-01 04:42Z' },
  runwayTime: { utc: '2027-01-01 04:55Z' },
};
const arr = {
  airport: { iata: 'LHR', icao: 'EGLL' },
  quality: ['Live'],
  terminal: '3',
  gate: 'B1',
  baggageBelt: '7',
  scheduledTime: { utc: '2027-01-01T11:15:00Z' },
  revisedTime: { utc: '2027-01-01 11:30Z' },
  runwayTime: { utc: '2027-01-01 11:20Z' },
};
const leg = {
  number: 'AA 0100',
  codeshareStatus: 'IsOperator',
  isCargo: false,
  callSign: 'AAL100',
  airline: { name: 'American Airlines', icao: 'AAL', iata: 'AA' },
  aircraft: { model: 'Boeing 777', reg: 'N123AB', modeS: 'A1B2C3' },
  lastUpdatedUtc: '2027-01-01 11:34Z',
  status: 'Arrived',
  departure: dep,
  arrival: arr,
  location: { lat: 51.4, lon: -0.46, reportedAtUtc: '2027-01-01T11:19:51Z' },
};
const share = {
  ...leg,
  number: 'BA 1500',
  codeshareStatus: 'IsCodeshared',
  airline: { name: 'British Airways', iata: 'BA', icao: 'BAW' },
};

function offline(replies: unknown[], limit = 400) {
  let now = Date.parse('2027-01-01T12:00:00Z');
  const sent: { url: URL; init: RequestInit; at: number }[] = [];
  const connection: Connection = {
    key: 'offline',
    limit,
    now: () => now,
    sleep: async (ms) => {
      now += ms;
    },
    async send(url, init) {
      sent.push({ url: new URL(url), init, at: now });
      const data = replies.shift();
      if (data === undefined) throw new Error('Unexpected request');
      return data instanceof Response ? data : Response.json(data);
    },
  };
  return {
    connection,
    sent,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

test('local departure date and airline aliases survive an overnight lookup without inferring other codeshares', async () => {
  using db = new Database(':memory:');
  const nextDay = { ...leg, departure: { ...dep, scheduledTime: { utc: '2027-01-01 05:10Z' } } };
  const { connection, sent } = offline([[share, nextDay, leg]]);
  const aero = createAero(db, connection, 'test');
  const result = await aero.search({ number: 'aal 0100', date });
  expect(result).toHaveLength(1);
  expect(result[0].flight).toMatchObject({
    date,
    number: 'AAL100',
    airline: 'American Airlines',
    departure: '2027-01-01T04:30:00.000Z',
  });
  expect(result[0].report).toMatchObject({
    status: 'arrived',
    takeoff: '2027-01-01T04:55:00.000Z',
    actualDeparture: '2027-01-01T04:42:00.000Z',
    landing: '2027-01-01T11:20:00.000Z',
    actualArrival: '2027-01-01T11:30:00.000Z',
    belt: '7',
    arrivalGate: 'B1',
    gate: 'A3',
    hex: 'a1b2c3',
    registration: 'N123AB',
    position: [51.4, -0.46, Date.parse('2027-01-01T11:19:51Z')],
  });
  expect(sent[0].url.pathname).toBe('/flights/number/AAL100/2026-12-31');
  expect(sent[0].url.searchParams.get('dateLocalRole')).toBe('Departure');
  expect(sent[0].url.searchParams.get('withLocation')).toBe('true');
});

test('a schedule-only terminal can be booked without copying live assignments into the booking', async () => {
  using db = new Database(':memory:');
  const scheduled = { ...leg, status: 'Expected', departure: { ...dep, quality: ['Basic'] } };
  const { connection, sent } = offline([[scheduled]]);
  const [match] = await createAero(db, connection, 'test').search({ number: 'AA100', date });
  expect(match.flight.departureTerminal).toBe('8');
  expect(match.flight.arrivalTerminal).toBeUndefined();
  expect(match.report?.terminal).toBeUndefined();
  expect(match.report?.arrivalTerminal).toBe('3');
  expect(sent).toHaveLength(1);
});

test('refresh disambiguates repeated legs by scheduled instant and never upgrades uncertain events', async () => {
  using db = new Database(':memory:');
  const later = { ...leg, departure: { ...dep, gate: 'B5', scheduledTime: { utc: '2027-01-01 04:50Z' } } };
  const uncertain = { ...leg, status: 'CanceledUncertain', location: { ...leg.location, lat: 98 } };
  const other = { ...leg, arrival: { ...arr, airport: { iata: 'CDG' } } };
  const { connection, sent } = offline([
    [later, other, share, uncertain],
    [later, leg],
  ]);
  const aero = createAero(db, connection, 'test');
  const report = await aero.refresh(Object.freeze({ ...flight }));
  expect(sent[0].url.pathname).toContain('/number/AA100/');
  expect(report).toMatchObject({ status: 'uncertain', departure: '2027-01-01T04:42:00.000Z', gate: 'A3' });
  expect(report?.takeoff).toBeUndefined();
  expect(report?.actualArrival).toBeUndefined();
  expect(report?.position).toBeUndefined();
  await expect(aero.refresh({ ...flight, departure: undefined, arrival: undefined })).rejects.toThrow(/multiple/i);
});

test('an explicitly linked marketing leg can supply status without charging for another request', async () => {
  using db = new Database(':memory:');
  const approximate = {
    ...share,
    departure: { ...dep, quality: ['Live', 'Approximate'] },
    arrival: { ...arr, revisedTime: null, predictedTime: arr.revisedTime },
  };
  const { connection } = offline([[approximate]]);
  const aero = createAero(db, connection, 'test');
  const report = await aero.refresh(flight);
  expect(report?.status).toBe('arrived');
  expect(report?.takeoff).toBeUndefined();
  expect(report?.arrival).toBeUndefined();
  expect(aero.usage().used).toBe(2);
});

test('FIDS covers local midnight to midnight, fills the implicit origin and deduplicates overlapping windows, not marketing codes', async () => {
  using db = new Database(':memory:');
  const boardLeg = { ...leg, departure: { ...dep, airport: undefined } };
  const wrongDay = { ...boardLeg, departure: { scheduledTime: { local: '2027-01-01 00:01-05:00' } } };
  const { connection, sent } = offline([{ departures: [boardLeg] }, { departures: [boardLeg, share, wrongDay] }]);
  const aero = createAero(db, connection, 'test');
  const route = { from: 'JFK', to: 'LHR', date };
  const [matches] = await Promise.all([aero.search(route), aero.search(route)]);
  expect(matches.map(({ flight }) => `${flight.number} ${flight.from}`).sort()).toEqual([
    'AA100 JFK',
    'BA1500 JFK',
  ]);
  expect(sent.map(({ url }) => url.pathname)).toEqual([
    '/flights/airports/iata/JFK/2026-12-31T00:00/2026-12-31T12:00',
    '/flights/airports/iata/JFK/2026-12-31T12:00/2027-01-01T00:00',
  ]);
  expect(sent.every(({ url }) => url.searchParams.get('withLeg') === 'true')).toBe(true);
  expect(sent[1].at - sent[0].at).toBeGreaterThanOrEqual(1_000);
  expect(aero.usage().used).toBe(4);
});

test('a 25-hour departure day is split within plan bounds and preflighted before spending units', async () => {
  using db = new Database(':memory:');
  const route = { from: 'JFK', to: 'CDG', date: '2026-11-01' };
  const { connection, sent } = offline(
    [{ departures: [] }, { departures: null }, new Response(null, { status: 204 })],
    4,
  );
  await expect(createAero(db, connection, 'test').search(route)).rejects.toThrow(/budget/i);
  expect(sent).toHaveLength(0);
  expect(await createAero(db, { ...connection, limit: 400 }, 'test').search(route)).toEqual([]);
  expect(sent.map(({ url }) => url.pathname.split('/').at(-1))).toEqual([
    '2026-11-01T06:00',
    '2026-11-01T12:00',
    '2026-11-02T00:00',
  ]);
});

test('credit billing persists across clients, leaves the last lookup for long haul and resets in a new UTC month', async () => {
  using db = new Database(':memory:');
  const { connection, sent, advance } = offline(
    [{ creditsRemaining: 8 }, [leg], { creditsRemaining: 3 }, new Response(null, { status: 204 })],
    10,
  );
  const aero = createAero(db, connection, 'test');
  await expect(aero.refill(10)).rejects.toThrow(/reserves/);
  await aero.refill(8);
  expect(sent[0].init.body).toBe('{"credits":8}');
  const restarted = createAero(db, connection, 'test');
  expect(restarted.usage().used).toBe(8);
  await expect(restarted.search({ number: 'AA100', date })).rejects.toThrow(/reserves/);
  expect((await restarted.refresh(flight))?.status).toBe('arrived');
  expect(await restarted.credits()).toBe(3);
  expect(restarted.usage().used).toBe(10);
  advance(31 * 86_400_000);
  expect(restarted.usage().used).toBe(0);
  expect(await restarted.search({ number: 'AA100', date })).toEqual([]);
});

test('webhooks require a notification for the subscribed number and do not trust a bare flight or trigger billing', async () => {
  using db = new Database(':memory:');
  const { connection, sent } = offline([{ id }, new Response(null, { status: 204 })]);
  const aero = createAero(db, connection, 'test');
  const url = 'https://example.org/api/webhook/owner-token';
  const sub = await aero.subscribe('AA 100', url);
  const timestampUtc = '2027-01-01T11:35:00Z';
  const event = {
    id,
    timestampUtc,
    deliveryAttempt: { seqNo: 1, costCredits: 2, timestampUtc },
    subscription: { id: sub, subject: { type: 'FlightByNumber', id: 'AA 100' } },
    flights: [share, leg, { ...leg, departure: {} }, { ...leg, lastUpdatedUtc: 'invalid' }],
  };
  expect(aero.webhook(event).map(({ flight }) => [flight.number, flight.date])).toEqual([['AA100', date]]);
  expect(aero.webhook({ flights: [leg] })).toEqual([]);
  expect(aero.webhook({ ...event, flights: [leg], deliveryAttempt: null })).toEqual([]);
  await aero.unsubscribe(sub);
  expect(sent.map(({ init }) => init.method)).toEqual(['POST', 'DELETE']);
  expect(sent[0].init.body).toBe(JSON.stringify({ url, maxDeliveryRetries: 0 }));
  expect(sent[1].url.pathname).toBe(`/subscriptions/webhook/${id}`);
  expect(aero.usage().used).toBe(0);
});

test('stopping an adapter cancels queued spending but still allows retiring old alerts', async () => {
  using db = new Database(':memory:');
  const { connection, sent } = offline([[leg], new Response(null, { status: 204 })]);
  const aero = createAero(db, connection, 'test');
  const first = aero.search({ date, number: 'AA100' });
  await Promise.resolve();
  const queued = aero.search({ date, number: 'BA1500' });
  aero.stop();
  await expect(queued).rejects.toThrow(/source changed/i);
  await first;
  await aero.unsubscribe(id);
  expect(sent.map(({ init }) => init.method)).toEqual(['GET', 'DELETE']);
  expect(aero.usage().used).toBe(2);
});

test('missing key, invalid balance and upstream quota errors are not empty results', async () => {
  using db = new Database(':memory:');
  const { connection } = offline([new Response(null, { status: 429 }), new Response(null, { status: 204 })]);
  const q = { number: 'AA100', date };
  await expect(createAero(db, { ...connection, key: undefined }, 'test').search(q)).rejects.toThrow(/not configured/);
  const aero = createAero(db, connection, 'test');
  await expect(aero.search(q)).rejects.toThrow(/quota/);
  await expect(aero.credits()).rejects.toThrow(/balance/);
});
