import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { createFlightAware } from '../server/provider/flightaware';
import type { Flight } from '../shared/model';

const date = '2026-11-01';
const route = { from: 'JFK', to: 'LHR', date };
const number = { number: 'AA100', date };
const saved: Flight = {
  ...route,
  id: '78f6722b-45ee-4d55-bf3f-14e2f3d508a9',
  number: 'BA1500',
  operatingNumber: 'AA 0100',
  departure: '2026-11-01T23:30:00-05:00',
  source: 'manual',
  outcome: 'planned',
};
const leg = {
  ident: 'AAL100',
  ident_icao: 'AAL100',
  ident_iata: 'AA100',
  fa_flight_id: 'AAL100-1793593800-airline-1234',
  scheduled_out: '2026-11-02T04:30:00Z',
  scheduled_in: '2026-11-02T11:15:00Z',
};
const live = {
  ...leg,
  origin: { code: 'KJFK', code_icao: 'KJFK', code_iata: 'JFK', timezone: 'America/New_York' },
  destination: { code: 'EGLL', code_icao: 'EGLL', code_iata: 'LHR', timezone: 'Europe/London' },
  codeshares_iata: ['BA1500'],
  actual_out: '2026-11-02T04:38:00Z',
  actual_in: '2026-11-02T11:16:00Z',
  gate_origin: 'A3',
  status: 'Arrived',
};

function offline(replies: unknown[], instant = '2026-11-02T12:00:00Z', limit = 1000) {
  let now = Date.parse(instant);
  const sent: { url: URL; init: RequestInit }[] = [];
  const connection = {
    key: 'offline',
    limit,
    now: () => now,
    async send(url: string, init: RequestInit) {
      sent.push({ url: new URL(url), init });
      const data = replies.shift();
      if (data instanceof Error) throw data;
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

test('equivalent numbers share pages, keep the original endpoint and filter by local departure day', async () => {
  using db = new Database(':memory:');
  const next = 'https://aeroapi.flightaware.com/other?max_pages=8&cursor=k%2B%2F%3D';
  const tomorrow = { ...live, scheduled_out: '2026-11-02T05:01:00Z', fa_flight_id: 'AAL100-next' };
  const { connection, sent } = offline([
    { flights: [live], links: { next } },
    { flights: [live, tomorrow], links: null },
  ]);
  const api = createFlightAware(db, connection, 'test');
  const [items] = await Promise.all([api.search({ number: 'aa 0100', date }), api.search(number)]);
  expect(items.map(({ flight }) => [flight.number, flight.from, flight.date])).toEqual([['AA100', 'JFK', date]]);
  expect(items[0].report?.source).toBe('FlightAware');
  expect(sent).toHaveLength(2);
  for (const { url, init } of sent) {
    expect(url.origin + url.pathname).toBe('https://aeroapi.flightaware.com/aeroapi/flights/AA100');
    expect(url.searchParams.get('ident_type')).toBe('designator');
    expect(url.searchParams.get('max_pages')).toBe('1');
    expect(url.searchParams.get('start')).toBe('2026-10-31T10:00:00Z');
    expect(url.searchParams.get('end')).toBe('2026-11-02T12:00:00Z');
    expect(url.href).not.toContain(connection.key);
    expect(new Headers(init.headers).get('x-apikey')).toBe(connection.key);
    expect(init.redirect).toBe('error');
  }
  expect(sent[1].url.searchParams.get('cursor')).toBe('k+/=');
  expect(api.usage().used).toBe(2);
});

test('route schedules cover the full 25-hour departure day and cost four units per page', async () => {
  using db = new Database(':memory:');
  const schedule = { ...leg, origin: 'KJFK', origin_iata: 'JFK', destination: 'EGLL', destination_iata: 'LHR' };
  const { connection, sent } = offline([
    { scheduled: [], links: { next: '?cursor=more' } },
    { scheduled: [schedule] },
  ]);
  const api = createFlightAware(db, connection, 'test');
  const items = await api.search({ ...route, from: ' jfk ' });
  expect(items[0].flight).toMatchObject(route);
  expect(sent[1].url.pathname).toBe('/aeroapi/schedules/2026-11-01T04:00:00Z/2026-11-02T05:00:00Z');
  expect(sent[1].url.searchParams.get('origin')).toBe('JFK');
  expect(sent[1].url.searchParams.get('destination')).toBe('LHR');
  expect(api.usage().used).toBe(8);
});

test('number search fills an uncovered future window and preserves digits in carrier codes', async () => {
  using db = new Database(':memory:');
  const { connection, sent } = offline([{ flights: [] }, { flights: [] }, { scheduled: [] }, { scheduled: [] }]);
  const api = createFlightAware(db, connection, 'test');
  await api.search(number);
  await api.search({ date: '2026-11-04', number: 'U2 0007' });
  await api.search({ date: '2026-09-10', number: 'AAL0100' });
  expect(sent[1].url.pathname).toBe('/aeroapi/flights/U27');
  expect(sent[1].url.searchParams.get('end')).toBe('2026-11-04T12:00:00Z');
  expect(sent[2].url.pathname).toBe('/aeroapi/schedules/2026-11-03T10:00:00Z/2026-11-05T12:00:00Z');
  expect(sent[2].url.searchParams.get('airline')).toBe('U2');
  expect(sent[2].url.searchParams.get('flight_number')).toBe('7');
  expect(sent[3].url.searchParams.get('airline')).toBe('AAL');
  expect(sent[3].url.searchParams.get('flight_number')).toBe('100');
});

test('a departure just beyond ten days can still be found by number without inventing a live status', async () => {
  using db = new Database(':memory:');
  const schedule = {
    ...leg,
    origin: 'KJFK',
    destination: 'EGLL',
    scheduled_out: '2026-11-01T05:15:00Z',
    scheduled_in: '2026-11-01T12:30:00Z',
  };
  const { connection, sent } = offline([{ flights: [] }, { scheduled: [schedule] }], '2026-11-11T12:00:00Z');
  const [item] = await createFlightAware(db, connection, 'test').search(number);
  expect(sent[0].url.searchParams.get('start')).toBe('2026-11-01T12:00:00Z');
  expect(item.flight.departure).toBe('2026-11-01T05:15:00.000Z');
  expect(item.report).toBeUndefined();
});

test('refresh uses only operator or booked status, skipping departures outside the live window', async () => {
  using db = new Database(':memory:');
  const { connection, sent } = offline([{ flights: [live] }, { flights: [] }]);
  const api = createFlightAware(db, connection, 'test');
  expect(await api.refresh(saved)).toMatchObject({ source: 'FlightAware', gate: 'A3' });
  expect(sent[0].url.pathname).toBe('/aeroapi/flights/AA100');
  expect(sent[0].url.searchParams.get('start')).toBe('2026-11-01T04:00:00Z');
  expect(sent[0].url.searchParams.get('end')).toBe('2026-11-02T05:00:00Z');
  const future = { ...saved, date: '2026-11-04', operatingNumber: undefined };
  expect(await api.refresh({ ...future, departure: '2026-11-04T11:30:00Z' })).toBeUndefined();
  expect(sent[1].url.pathname).toBe('/aeroapi/flights/BA1500');
  expect(await api.refresh({ ...future, departure: '2026-11-04T12:30:00Z' })).toBeUndefined();
  expect(await api.refresh({ ...saved, date: '2026-10-10', departure: undefined })).toBeUndefined();
  expect(sent).toHaveLength(2);
});

test('invalid searches and dates outside the calendar schedule horizon cost nothing', async () => {
  using db = new Database(':memory:');
  const { connection, sent } = offline([{ scheduled: [] }], '2028-05-31T12:00:00Z');
  const api = createFlightAware(db, connection, 'test');
  await expect(api.search({ ...route, date: '2028-02-28' })).rejects.toThrow(/3 months/);
  await expect(api.search({ ...route, date: '2029-06-01' })).rejects.toThrow(/year/);
  await expect(api.search({ ...route, to: 'KJFK' })).rejects.toThrow(/different/);
  await expect(api.search({ date, number: 'AA?100' })).rejects.toThrow(/flight number/);
  await api.search({ ...route, date: '2028-02-29' });
  expect(sent).toHaveLength(1);
  expect(sent[0].url.pathname).toContain('/schedules/2028-02-29T12:00:00Z/');
});

test('the monthly cap stops pagination before dispatch, survives a restart and resets at UTC midnight', async () => {
  using db = new Database(':memory:');
  const { connection, sent, advance } = offline(
    [{ scheduled: [], links: { next: '?cursor=more' } }, { flights: [] }],
    '2026-11-30T23:59:59Z',
    5,
  );
  await expect(createFlightAware(db, connection, 'test').search(route)).rejects.toThrow(/budget/);
  const restarted = createFlightAware(db, connection, 'test');
  expect(restarted.usage()).toEqual({ enabled: true, used: 4, limit: 5 });
  const today = { ...number, date: '2026-11-30' };
  await restarted.search(today);
  await expect(restarted.search(today)).rejects.toThrow(/budget/);
  expect(sent).toHaveLength(2);
  advance(1000);
  expect(restarted.usage().used).toBe(0);
});

test('broad results are never silently truncated and the rolling minute survives a month boundary', async () => {
  using db = new Database(':memory:');
  const pages = Array.from({ length: 10 }, (_, i) => ({ flights: [], links: { next: `?cursor=${i}` } }));
  const { connection, sent, advance } = offline([...pages, { flights: [] }], '2026-11-30T23:59:30Z');
  const today = { ...number, date: '2026-11-30' };
  await expect(createFlightAware(db, connection, 'test').search(today)).rejects.toThrow(/too broad/);
  advance(30_000);
  const api = createFlightAware(db, connection, 'test');
  await expect(api.search(today)).rejects.toThrow(/minute/);
  expect(sent).toHaveLength(10);
  advance(30_000);
  expect(await api.search(today)).toEqual([]);
  expect(api.usage().used).toBe(1);
});

test('stopping a pending search prevents billing a second page with the old key', async () => {
  using db = new Database(':memory:');
  const { connection, sent } = offline([{ flights: [], links: { next: '?cursor=more' } }]);
  const api = createFlightAware(db, connection, 'test');
  const search = api.search(number);
  api.stop?.();
  await expect(search).rejects.toThrow(/source changed/i);
  expect(sent).toHaveLength(1);
  expect(api.usage().used).toBe(1);
});

test('unsafe pagination, quota errors, malformed data and transport failures do not look like no matches', async () => {
  using db = new Database(':memory:');
  const { connection, sent } = offline([
    { flights: [], links: { next: '//example.org/flights?cursor=foreign' } },
    new Response('private upstream response', { status: 429 }),
    { scheduled: [] },
    new Error('private transport detail'),
  ]);
  const api = createFlightAware(db, connection, 'test');
  await expect(api.search(number)).rejects.toThrow(/page link/);
  await expect(api.search(number)).rejects.toThrow(/quota/);
  await expect(api.search(number)).rejects.toThrow(/invalid flight list/);
  await expect(api.search(number)).rejects.toThrow(/unreachable/);
  expect(sent.every(({ url }) => url.origin === 'https://aeroapi.flightaware.com')).toBe(true);
  expect(api.usage().used).toBe(4);
});
