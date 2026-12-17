import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import type { Flight, Report } from '../shared/model';
import { createRegional } from '../server/provider/regional';

const flight: Flight = {
  id: 'afa91c58-23c8-4212-86c2-b401a1989312',
  source: 'manual',
  outcome: 'planned',
  number: 'MU 0156',
  from: 'PVG',
  to: 'PEK',
  date: '2026-12-16',
  departure: '2026-12-16T03:00:00Z',
  arrival: '2026-12-16T05:00:00Z',
};

const headers =
  '航廈,種類,航空公司代碼,航空公司中文,班次,機門,表訂日期,表訂時間,預計日期,預計時間,往來地點,往來地點英文,往來地點中文,航班狀態,機型,其他航點,行李轉盤,報到櫃台,航班動態中文,航班動態英文';

test('Taoyuan matches the arrival day and direction, even when both departure and estimate have different dates', async () => {
  using db = new Database(':memory:');
  const inbound = {
    ...flight,
    from: 'YVR',
    to: 'TPE',
    number: 'BR9',
    date: '2026-12-15',
    departure: '2026-12-16T01:30:00Z',
    arrival: '2026-12-16T15:45:00Z',
  };
  const board = `\uFEFF${headers}
1,D,BR,長榮,9,A1,2026/12/16,23:45:00,,,YVR,,,,,,,10,取消,Cancelled
1,A,BR,長榮,9,A3,2026/12/15,23:45:00,,,YVR,,,,,,5,,取消,Cancelled
2,A,BR,長榮,0009,D02,2026/12/16,23:45:00,2026/12/17,00:15:00,YVR,"Vancouver, BC",,延誤 Delayed,77W,,12,,延誤,Delayed`;
  const app = createRegional(db, {
    now: () => Date.parse('2026-12-16T15:00:00Z'),
    request: async () => new Response(board),
  });
  const [report] = await app.refresh(inbound);
  expect(report).toMatchObject({
    source: 'TPE',
    status: 'delayed',
    arrivalGate: 'D02',
    arrivalTerminal: '2',
    belt: '12',
    arrival: '2026-12-16T16:15:00.000Z',
  });
  expect(report.gate).toBeUndefined();
  expect(report.actualArrival).toBeUndefined();
  expect(await app.refresh({ ...inbound, arrival: undefined })).toEqual([]);
  expect(await app.refresh({ ...inbound, arrival: '2026-12-16T15:55:00Z' })).toEqual([]);
});

test('Avinor pairs codeshares, preserves both airport ends and does not treat new information as a revised time', async () => {
  using db = new Database(':memory:');
  const leg = {
    ...flight,
    from: 'ENGM',
    to: 'BGO',
    number: 'LH123',
    departure: '2026-12-16T10:30:00Z',
    arrival: '2026-12-16T11:30:00Z',
  };
  const row = `<flight uniqueId="123"><flight_id>SK12</flight_id><arr_dep>D</arr_dep><airport>BGO</airport>
    <codeshareAirlineDesignators>UA,LH</codeshareAirlineDesignators><codeshareFlightNumbers>42,0123</codeshareFlightNumbers>
    <schedule_time>2026-12-16T10:30:00Z</schedule_time><gate>D7</gate><status code="E" time="2026-12-16T10:45:00Z"/></flight>`;
  const arrival = `<flight uniqueId="124"><flightId>LH123</flightId><arr_dep>A</arr_dep><airport>OSL</airport>
    <schedule_time>2026-12-16T11:30:00Z</schedule_time><status code="N" time="2026-12-16T12:00:00Z"/>
    <gate>5</gate><belt_number>2</belt_number></flight>`;
  let calls = 0;
  const app = createRegional(db, {
    now: () => Date.parse('2026-12-16T10:00:00Z'),
    request: async (url) => {
      calls++;
      const code = new URL(url).searchParams.get('airport');
      const rows = code === 'OSL' ? row + row.replace('10:30:00', '11:30:00').replace('123"', '125"') : arrival;
      return new Response(
        `<airport name="${code}"><flights lastUpdate="2026-12-16T09:59:00Z">${rows}</flights></airport>`,
      );
    },
  });
  const [reports, ambiguous] = await Promise.all([
    app.refresh(leg),
    app.refresh({ ...leg, departure: undefined, arrival: undefined }),
  ]);
  expect(reports).toHaveLength(1);
  expect(reports[0]).toMatchObject({
    source: 'Avinor',
    status: 'delayed',
    departure: '2026-12-16T10:45:00.000Z',
    gate: 'D7',
    arrivalGate: '5',
    belt: '2',
  });
  expect(reports[0].arrival).toBeUndefined();
  expect(ambiguous).toEqual([]);
  expect(await app.refresh({ ...leg, number: 'UA123' })).toEqual([]);
  expect(calls).toBe(2);
});

test('ODPT clips to validity, respects frequency, and resolves midnight using the matched local day', async () => {
  using db = new Database(':memory:');
  const leg = {
    ...flight,
    number: 'UA101',
    operatingNumber: 'NH 9',
    from: 'HND',
    to: 'FUK',
    departure: '2026-12-16T14:50:00Z',
    arrival: '2026-12-16T16:25:00Z',
  };
  const row = {
    '@type': 'odpt:FlightInformationDeparture',
    'odpt:operator': 'odpt.Operator:ANA',
    'odpt:frequency': 120,
    'dc:date': '2026-12-16T23:29:58+09:00',
    'dct:valid': '2026-12-16T23:30:20+09:00',
    'odpt:flightNumber': ['NH009'],
    'odpt:departureAirport': 'odpt.Airport:HND',
    'odpt:destinationAirport': 'odpt.Airport:FUK',
    'odpt:flightStatus': 'odpt.FlightStatus:Delayed',
    'odpt:departureAirportTerminal': 'odpt.AirportTerminal:HND.T2',
    'odpt:departureGate': '62A',
    'odpt:scheduledDepartureTime': '23:50',
    'odpt:estimatedDepartureTime': '00:10',
  };
  let now = Date.parse('2026-12-16T14:30:00Z');
  let calls = 0;
  const app = createRegional(db, {
    now: () => now,
    odptKey: 'test',
    request: async () => {
      calls++;
      return Response.json([
        row,
        { ...row, 'dct:valid': undefined },
        { ...row, 'dct:valid': '2026-12-16T23:30:00+09:00' },
        { ...row, 'odpt:destinationAirport': 'odpt.Airport:ITM' },
      ]);
    },
  });
  const [report] = await app.refresh(leg);
  expect(report).toMatchObject({
    source: 'ODPT',
    gate: '62A',
    terminal: 'T2',
    status: 'delayed',
    departure: '2026-12-16T15:10:00.000Z',
    at: '2026-12-16T14:29:58.000Z',
    validUntil: '2026-12-16T14:30:20.000Z',
  });
  now += 20_000;
  expect(await app.refresh(leg)).toEqual([]);
  expect(calls).toBe(1);
  now += 100_000;
  expect(await app.refresh(leg)).toEqual([]);
  expect(calls).toBe(2);
});

test('FAA reports only relevant airport notices and never projects an average or closure onto the leg', async () => {
  using db = new Database(':memory:');
  const leg = {
    ...flight,
    from: 'JFK',
    to: 'LAX',
    departure: '2026-12-16T23:45:00Z',
    arrival: '2026-12-17T05:30:00Z',
  };
  const xml = `<AIRPORT_STATUS_INFORMATION><Update_Time>Wed Dec 16 23:58:43 2026 GMT</Update_Time>
    <Delay_type><Name>Ground Delay Programs</Name><Ground_Delay_List>
    <Ground_Delay><ARPT>JFK</ARPT><Reason>wind</Reason><Avg>2 hours</Avg></Ground_Delay>
    <Ground_Delay><ARPT>LGA</ARPT><Reason>snow</Reason></Ground_Delay></Ground_Delay_List></Delay_type>
    <Delay_type><Name>Airport Closures</Name><Airport_Closure_List><Airport><ARPT>LAX</ARPT><Reason>GA only</Reason>
    </Airport></Airport_Closure_List></Delay_type></AIRPORT_STATUS_INFORMATION>`;
  let now = Date.parse('2026-12-16T23:59:00Z');
  const app = createRegional(db, { now: () => now, request: async () => new Response(xml) });
  expect(await app.refresh(leg)).toEqual([
    {
      source: 'FAA',
      at: '2026-12-16T23:58:43.000Z',
      fetched: '2026-12-16T23:59:00.000Z',
      validUntil: '2026-12-17T00:00:43.000Z',
      context: 'Airport conditions only. JFK: Ground Delay Programs (wind); LAX: Airport Closures (GA only)',
    },
  ]);
  now += 120_000;
  expect(await app.refresh(leg)).toEqual([]);
});

function rpc(data: unknown[]) {
  return Response.json({
    jsonrpc: '2.0',
    id: 1,
    result: { content: [{ type: 'text', text: JSON.stringify({ data }) }] },
  });
}

test('VariFlight is a mainland-only fallback; simultaneous stale and missing checks cost one request', async () => {
  using db = new Database(':memory:');
  const now = Date.parse('2026-12-16T02:00:00Z');
  const fresh: Report = {
    source: 'AeroDataBox',
    at: '2026-12-16T01:59:00Z',
    fetched: '2026-12-16T02:00:00Z',
    validUntil: '2026-12-16T03:00:00Z',
    status: 'scheduled',
  };
  const row = {
    FlightNo: 'MU156',
    FlightDepcode: 'PVG',
    FlightArrcode: 'PEK',
    FlightDeptimePlanDate: '2026-12-16 11:00:00',
    FlightDeptimeReadyDate: '2026-12-16 11:25:00',
    FlightState: '可能取消',
    BoardGate: 'D23',
    FlightHTerminal: 'T1',
    FlightTerminal: 'T2',
    FlightArrtimeDate: '0',
    BaggageID: '0',
  };
  const app = createRegional(db, {
    now: () => now,
    variFlightKey: 'test',
    request: async () =>
      rpc([{ ...row, FlightArrcode: 'PKX' }, { ...row, FlightDeptimePlanDate: '2026-12-17 11:00:00' }, row]),
  });
  expect(await app.refresh(flight, fresh)).toEqual([]);
  expect(await app.refresh({ ...flight, from: 'HKG', to: 'MFM' })).toEqual([]);
  expect(app.usage().chinaCalls).toBe(0);
  const [a, b] = await Promise.all([
    app.refresh(flight, { ...fresh, at: '2026-12-16T01:00:00Z' }),
    app.refresh(flight),
  ]);
  expect(a).toEqual(b);
  expect(a[0]).toMatchObject({
    source: 'VariFlight',
    status: 'uncertain',
    departure: '2026-12-16T03:25:00.000Z',
    gate: 'D23',
    terminal: 'T1',
    arrivalTerminal: 'T2',
  });
  expect(a[0].belt).toBeUndefined();
  expect(a[0].landing).toBeUndefined();
  expect(app.usage()).toEqual({ china: true, chinaCalls: 1, japan: false });
});

test('the monthly limit survives restarts and entered-but-failed calls, and resets in the next UTC month', async () => {
  using db = new Database(':memory:');
  let now = Date.parse('2026-12-16T02:00:00Z');
  let attempts = 0;
  const options = {
    now: () => now,
    variFlightKey: 'test',
    request: async () => {
      if (++attempts === 1) throw new Error('sensitive vendor response');
      return rpc([]);
    },
  };
  const app = createRegional(db, options);
  await expect(app.refresh(flight)).rejects.toThrow('VariFlight: Could not read feed');
  const restarted = createRegional(db, options);
  expect(await restarted.refresh(flight)).toEqual([]);
  expect(attempts).toBe(1);
  await Promise.all(Array.from({ length: 19 }, (_, i) => restarted.refresh({ ...flight, number: `MU${i + 1}` })));
  await expect(app.refresh({ ...flight, number: 'MU99' })).rejects.toThrow('Monthly limit');
  expect(attempts).toBe(20);
  expect(app.usage().chinaCalls).toBe(20);
  now = Date.parse('2027-01-01T02:00:00Z');
  await app.refresh({
    ...flight,
    date: '2027-01-01',
    departure: '2027-01-01T03:00:00Z',
    arrival: '2027-01-01T05:00:00Z',
  });
  expect(app.usage().chinaCalls).toBe(1);
  expect(attempts).toBe(21);
});

test('an unavailable supplemental feed does not suppress a successful local cancellation', async () => {
  using db = new Database(':memory:');
  const app = createRegional(db, {
    now: () => Date.parse('2026-12-16T02:00:00Z'),
    odptKey: 'test',
    request: async (url) =>
      new URL(url).hostname === 'api.odpt.org'
        ? new Response(null, { status: 503 })
        : new Response(`${headers}\n2,D,JL,日本航空,802,C1,2026-12-16,11:00,,,NRT,,,,,,,,取消,Cancelled`),
  });
  const reports = await app.refresh({ ...flight, from: 'TPE', to: 'NRT', number: 'JL802' });
  expect(reports).toMatchObject([{ source: 'TPE', status: 'canceled', gate: 'C1' }]);
});
