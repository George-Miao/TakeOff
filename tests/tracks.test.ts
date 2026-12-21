import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { gzipSync } from 'node:zlib';
import { pack } from 'tar-stream';
import { localParts } from '../shared/airports';
import { flightSchema, type Flight, type Point, type Report } from '../shared/model';
import { createStore } from '../server/store';
import { createTracker } from '../server/tracks';
import { parseReleases, scan, type Cursor } from '../server/provider/adsblol/archive';
import { attachment } from '../server/tracks/attachments';
import { createPositionBudget, position, target } from '../server/provider/adsblol/live';
import { collect, decide, type Matches } from '../server/provider/adsblol/match';
import { compact, itinerary, minute, type Fix } from '../server/tracks/paths';
import { restored, type Job } from '../server/tracks/state';

const trip: Flight = {
  id: 'dd1aba48-ddcd-47a4-9176-45e37d628e4e',
  number: 'AA123',
  date: '2025-12-31',
  from: 'SFO',
  to: 'LAX',
  source: 'manual',
  outcome: 'flown',
  registration: 'N123AA',
  takeoff: '2025-12-31T23:30:00Z',
  landing: '2026-01-01T00:30:00Z',
};
const start = Date.parse(trip.takeoff!);
const fixes = Array.from({ length: 7 }, (_, i) => [
  i * 600,
  37.62 - (i * 3.68) / 6,
  -122.38 + (i * 3.97) / 6,
  3000,
  320,
  140,
  0,
  0,
  i % 2 ? null : { flight: 'AAL123  ' },
]);

async function* chunks(bytes: Buffer) {
  // Break headers, gzip members and tar padding at unrelated boundaries.
  for (let i = 0; i < bytes.length; i += 113) yield bytes.subarray(i, i + 113);
}

async function archive(doc: unknown) {
  const file = pack();
  file.entry({ name: 'heatmap/other.json' }, Buffer.from('{}'));
  file.entry({ name: '../../traces/cd/trace_full_ab12cd.json' }, Buffer.from('invalid'));
  file.entry({ name: './2025/12/31/traces/cd/trace_full_ab12cd.json' }, gzipSync(JSON.stringify(doc)));
  file.finalize();
  const blocks: Buffer[] = [];
  for await (const block of file) if (Buffer.isBuffer(block)) blocks.push(block);
  return Buffer.concat(blocks);
}

test('chooses a single complete ordered asset set by embedded date, not repository year', () => {
  const tag = 'v2025.12.31-planes-readsb-prod-0';
  const base = `https://github.com/adsblol/globe_history_2026/releases/download/${tag}/${tag}.tar`;
  expect(parseReleases(`${base}.ab,${base}.aa`, 2026).get('2025-12-31')).toEqual([`${base}.aa`, `${base}.ab`]);
  expect(parseReleases(`${base}.aa,${base}.ac`, 2026).size).toBe(0);
  expect(parseReleases(base.replace('github.com', 'example.com'), 2026).size).toBe(0);
  expect(parseReleases(base.replaceAll('prod', 'mlatonly'), 2026).size).toBe(0);
});

test('reads gzip inside split tar, combines only the selected UTC slices and ignores a prior leg', async () => {
  const plan = itinerary(trip)!;
  expect(plan.days).toEqual(['2025-12-31', '2026-01-01']);
  const bytes = await archive({
    icao: 'ab12cd',
    r: 'N123AA',
    timestamp: start / 1000 - 5.125,
    trace: [
      [-9000, 34, -118, 5000, 100, 0, 0, 0, { flight: 'AAL456' }],
      [-3000, 37.61, -122.4, 'ground'],
      ...fixes.map((row) => [Number(row[0]) + 5.125, ...row.slice(1)]),
    ],
  });
  const days: Matches[] = [];
  for (const date of plan.days) {
    const cursor: Cursor = { offset: 0, valid: 0, corrupt: 0, release: 'local', sizes: [] };
    const hits: Matches = { fragments: [], overflow: false };
    await scan(chunks(bytes), date, cursor, new Map([[plan, hits]]), () => {
      throw new Error('Unexpected large archive');
    });
    expect(cursor.corrupt).toBe(0);
    days.push(hits);
  }
  const result = decide(plan, days, false);
  expect(result.state).toBe('ready');
  expect(result.track?.paths[0].map((p) => p[2])).toEqual(fixes.map((_, i) => start + i * 600_000));
  expect(result.track?.distanceKm).toBeGreaterThan(500);
  expect(decide(plan, [days[0]], true).state).toBe('review');
});

test('an interrupted archive resumes at a header, not inside the next aircraft’s compressed trace', async () => {
  const plan = itinerary(trip)!;
  const cursor: Cursor = { offset: 0, valid: 0, corrupt: 0, release: 'local', sizes: [] };
  const matches: Matches = { fragments: [], overflow: false };
  const legs = new Map([[plan, matches]]);
  const bytes = await archive({ icao: 'ab12cd', r: 'N123AA', timestamp: start / 1000, trace: fixes });
  const checkpoint = () => {
    expect(cursor.offset % 512).toBe(0);
  };
  const cut = bytes.indexOf(Buffer.from([0x1f, 0x8b])) + 10;
  await expect(scan(chunks(bytes.subarray(0, cut)), plan.days[0], cursor, legs, checkpoint)).rejects.toThrow();
  expect(cursor.offset).toBeGreaterThan(0);
  expect(cursor.offset).toBeLessThan(cut);
  await scan(chunks(bytes.subarray(cursor.offset)), plan.days[0], cursor, legs, checkpoint);
  expect(matches.fragments[0].points[0][2]).toBe(start);
  expect(matches.fragments).toHaveLength(1);
});

test('duplicate callsigns remain ambiguous and conflicting registrations rule out both aircraft', () => {
  const time = Date.parse('2025-12-31T20:00:00Z');
  const f = {
    ...trip,
    takeoff: new Date(time).toISOString(),
    landing: new Date(time + 60 * minute).toISOString(),
  };
  const unknown = itinerary({ ...f, registration: undefined })!;
  const known = itinerary(f)!;
  const options: Matches = { fragments: [], overflow: false };
  const rejected: Matches = { fragments: [], overflow: false };
  for (const [hex, r] of [
    ['abc001', 'N444XX'],
    ['abc002', 'N555XX'],
  ]) {
    collect(
      { icao: hex, r, timestamp: time / 1000, trace: fixes },
      hex,
      Date.parse(f.date),
      new Map([
        [unknown, options],
        [known, rejected],
      ]),
    );
  }
  expect(decide(known, [rejected], false).state).toBe('missing');
  const review = decide(unknown, [options], false);
  expect(review.track).toBeUndefined();
  expect(review.candidates).toHaveLength(2);
  expect(review.candidates?.[0]).toMatchObject({ callSign: 'AAL123', registration: 'N444XX' });
});

const jetBlue: Flight = {
  ...trip,
  number: 'B67',
  from: 'JFK',
  to: 'LHR',
  registration: undefined,
  takeoff: '2025-12-31T02:00:00Z',
  landing: '2025-12-31T09:00:00Z',
};
const first = Date.parse(jetBlue.takeoff!);
const atlantic: Fix[] = [
  [40.62, -73.78, first],
  [40.63, -73.72, first + minute],
  [51.46, -0.55, first + 419 * minute],
  [51.46, -0.47, first + 420 * minute],
];

function crossing(callSign: string, points = atlantic) {
  return { callSign, points, hex: 'abcd12', openStart: false, openEnd: false };
}

test('a unique airline and flight number wins over route and suffix matches without filling ocean gaps', () => {
  const other = { ...crossing('UAL7'), hex: 'bed123' };
  const matches = { fragments: [other, crossing('JBU7')], overflow: false };
  const plan = itinerary(jetBlue)!;
  const ready = decide(plan, [matches], false);
  expect(ready.state).toBe('ready');
  expect(ready.track).toMatchObject({ partial: true, paths: [atlantic.slice(0, 2), atlantic.slice(2)] });
  expect(decide(plan, [{ ...matches, fragments: [other] }], false).state).toBe('review');
  expect(decide(plan, [matches], true).state).toBe('review');
  expect(decide(plan, [{ ...matches, overflow: true }], false).state).toBe('review');
  const unknown = itinerary({ ...jetBlue, number: 'ZZ7' })!;
  expect(decide(unknown, [matches], false).state).toBe('review');
});

test('the operating flight takes priority over a codeshare and a short approach is not enough', () => {
  const leg = itinerary({ ...jetBlue, operatingNumber: 'B6 20' })!;
  const matches = { fragments: [crossing('JBU7')], overflow: false };
  expect(decide(leg, [matches], false).state).toBe('review');
  expect(decide(leg, [{ ...matches, fragments: [crossing('JBU20')] }], false).state).toBe('ready');
  const connection = itinerary({ ...jetBlue, number: 'DL5372', operatingNumber: 'EDV5372' })!;
  const arrival = crossing('EDV5372', [[51, -1, first + 410 * minute], ...atlantic.slice(2)]);
  expect(decide(connection, [{ ...matches, fragments: [arrival] }], false).state).toBe('review');
});

const outbound: Fix[] = [
  [37.62, -122.38, start],
  [37.2, -121.92, start + 6 * minute],
  [36.36, -121.02, start + 16 * minute],
];
const inbound: Fix[] = [
  [35.15, -119.74, start + 44 * minute],
  [34.55, -119.08, start + 52 * minute],
  [33.94, -118.41, start + 60 * minute],
];

test('regional operators must match both the ticketing carrier and flight number unless explicitly specified', () => {
  for (const [number, callSign, points] of [
    ['DL5372', 'EDV5372', inbound],
    ['DL5733', 'RPA5733', outbound],
    ['UA3591', 'RPA3591', inbound],
    ['UA4453', 'GJS4453', outbound],
    ['UA6103', 'ASH6103', inbound],
  ] as const) {
    const plan = itinerary({ ...trip, registration: undefined, number })!;
    const matches = { fragments: [crossing(callSign, points)], overflow: false };
    expect(decide(plan, [matches], false)).toMatchObject({ state: 'ready', track: { partial: true, paths: [points] } });
    expect(decide(plan, [matches], true).state).toBe('review');
  }
  const matches = { fragments: [crossing('EDV5372', inbound)], overflow: false };
  for (const flight of [{ number: 'UA5372' }, { number: 'DL5372', operatingNumber: 'RPA5372' }]) {
    const plan = itinerary({ ...trip, ...flight, registration: undefined })!;
    expect(decide(plan, [matches], false).state).toBe('review');
  }
  const differentNumber = itinerary({ ...trip, number: 'DL5373', registration: undefined })!;
  expect(decide(differentNumber, [matches], false).track).toBeUndefined();
});

test('an explicit regional operator overrides the marketing carrier even without a catalog ICAO entry', () => {
  const leg = itinerary({ ...trip, registration: undefined, number: 'DL5372', operatingNumber: 'YX5372' })!;
  const mainline = crossing('DAL5372', inbound);
  const partner = { ...crossing('EDV5372', inbound), hex: 'ab1201' };
  const operator = { ...crossing('RPA5372', outbound), hex: 'ab1202' };
  const matches = { fragments: [mainline, partner, operator], overflow: false };
  expect(decide(leg, [matches], false).track?.paths).toEqual([outbound]);
});

test('one-sided coverage requires a timed endpoint, plausible movement and a unique matching callsign', () => {
  const flight = { ...trip, registration: undefined };
  const matches = { fragments: [crossing('AAL123', inbound)], overflow: false };
  const plan = itinerary(flight)!;
  expect(decide(plan, [matches], false).track?.paths).toEqual([inbound]);
  const missing = itinerary({ ...flight, landing: undefined })!;
  const early = itinerary({ ...flight, landing: new Date(start + 140 * minute).toISOString() })!;
  for (const leg of [missing, early]) expect(decide(leg, [matches], false).state).toBe('review');
  const other = { ...crossing('AAL123', outbound), hex: 'def123' };
  expect(decide(plan, [matches, { fragments: [other], overflow: false }], false).state).toBe('review');
  const tailOnly = { ...crossing('UAL123', inbound), registration: trip.registration };
  const jump = crossing('AAL123', [outbound[0], outbound[1], [35, -120, start + 7 * minute]]);
  for (const fragment of [tailOnly, jump]) {
    expect(decide(itinerary(trip)!, [{ fragments: [fragment], overflow: false }], false).state).toBe('review');
  }
});

test('a full buffer of unrelated flights does not block a verified match or hide a verified rival', () => {
  const time = Date.parse('2025-12-31T20:00:00Z');
  const plan = itinerary({
    ...trip,
    registration: undefined,
    number: 'UA4453',
    takeoff: new Date(time).toISOString(),
    landing: new Date(time + 60 * minute).toISOString(),
  })!;
  const batch: Matches = { fragments: [], overflow: false };
  const legs = new Map([[plan, batch]]);
  function add(i: number, flight: string) {
    const hex = i.toString(16).padStart(6, '0');
    const trace = fixes.map((row) => [...row.slice(0, 8), { flight }]);
    collect({ icao: hex, timestamp: time / 1000 + i, trace }, hex, Date.parse(trip.date), legs);
  }
  for (let i = 1; i <= 20; i++) add(i, 'AAL4453');
  add(21, 'GJS4453');
  expect(decide(plan, [batch], false).track?.paths[0][0][2]).toBe(time + 21_000);
  add(22, 'UAL4453');
  expect(decide(plan, [batch], false).state).toBe('review');
});

test('a discarded overnight continuation can still identify a rival after checkpoint restore', () => {
  const flight = { ...trip, registration: undefined };
  const plan = itinerary(flight)!;
  const days: Job[] = plan.days.map((date) => ({
    date,
    stage: 'waiting',
    due: start,
    attempts: 0,
    matches: { fragments: [], overflow: false },
  }));
  function add(day: number, hex: string, trace: unknown[][]) {
    const { date, matches } = days[day];
    collect({ icao: hex, timestamp: start / 1000, trace }, hex, Date.parse(date), new Map([[plan, matches]]));
  }
  // Only two departure fixes: not enough to qualify without the next day's arrival.
  add(0, 'aaa001', fixes.slice(0, 2));
  add(1, 'bbb002', fixes.slice(3));
  const anonymous = fixes.slice(3).map((row) => row.slice(0, 8));
  for (let i = 0; i < 16; i++) add(1, `ccc0${i.toString(16).padStart(2, '0')}`, anonymous);
  expect(decide(plan, days.map((d) => d.matches), false).state).toBe('ready');

  add(1, 'aaa001', anonymous);
  const record = { id: flight.id, kind: 'archive', info: { state: 'queued' }, days };
  const [saved] = restored({ version: 1, records: [record] }, new Map([[flight.id, flight]]));
  expect(decide(plan, saved.days.map((d) => d.matches), false).state).toBe('review');
});

test('only complete saved searches upgrade on restart and restore, even with few remaining candidates', () => {
  using db = new Database(':memory:', { strict: true });
  const store = createStore(db, 'test');
  store.replace([jetBlue]);
  const old = createTracker(db, store, undefined, false);
  const legacy = itinerary({ ...jetBlue, number: 'ZZ7' })!;
  const batch = { fragments: [crossing('JBU7'), crossing('DAL1')], overflow: false };
  const record = { id: jetBlue.id, kind: 'archive', info: decide(legacy, [batch], false), days: [] };
  const backup = { version: 1, records: [record] };
  old.restore(backup);
  expect(old.read(jetBlue.id)?.state).toBe('review');
  const tracker = createTracker(db, store, undefined, true);
  expect(tracker.read(jetBlue.id)?.state).toBe('ready');
  tracker.restore(backup);
  expect(tracker.backup().records[0].info.track.paths).toEqual([atlantic.slice(0, 2), atlantic.slice(2)]);
  const crowded = {
    ...record.info,
    message: 'Many possible flights. Showing the strongest matches. Add timing or registration to narrow the search.',
  };
  const lostIdentity = decide(itinerary(jetBlue)!, [{ ...batch, overflow: true }], false);
  const incomplete = decide(legacy, [batch], true);
  for (const info of [crowded, lostIdentity, incomplete]) {
    tracker.restore({ version: 1, records: [{ ...record, info }] });
    expect(tracker.backup().records[0].info).toEqual(info);
  }
});

test('a provider cooldown and the rolling IP allowance survive midnight and tracker restarts', () => {
  const db = new Database(':memory:');
  try {
    const budget = createPositionBudget(db, 'test');
    const now = Date.parse('2025-01-01T23:58:00Z');
    expect(budget.reserve('first', now)).toBe(true);
    expect(budget.reserve('first', now + minute)).toBeUndefined();
    const other = createPositionBudget(db, 'other');
    expect(other.reserve('first', now)).toBe(true);
    budget.limited('first', now, '600', now);
    const restarted = createPositionBudget(db, 'test');
    expect(restarted.reserve('first', now + minute)).toBeUndefined();
    expect(typeof other.reserve('second', now + 5 * minute)).toBe('string');
    for (let i = 0; i < 498; i++) expect(restarted.reserve(`leg-${i}`, now + 10 * minute)).toBe(true);
    expect(typeof other.reserve('next', now + 1439 * minute)).toBe('string');
    expect(restarted.reserve('next', now + 1440 * minute)).toBe(true);
  } finally {
    db.close();
  }
});

test('only accepts a fresh, unique, corroborated in-flight fix and uses position age', () => {
  const now = start + 15 * minute;
  const f: Flight = { ...trip, landing: undefined, outcome: 'planned' };
  const report: Report = {
    source: 'AeroDataBox',
    status: 'airborne',
    hex: 'AB12CD',
    registration: 'N123AA',
    callSign: 'AAL123',
    at: new Date(now).toISOString(),
    fetched: new Date(now).toISOString(),
    validUntil: new Date(now + minute).toISOString(),
  };
  const query = target(f, [report], now);
  if (typeof query !== 'object') throw new Error('Should be tracking');
  const ac = { hex: 'ab12cd', r: 'N123AA', flight: 'aal123  ', seen: 0, seen_pos: 17.5, lat: 36.6, lon: -121.4 };
  expect(position(f, query, { now, ac: [ac] }, now)?.fix).toEqual([ac.lat, ac.lon, now - 17500]);
  for (const list of [
    [ac, ac],
    [{ ...ac, seen_pos: 61 }],
    [{ ...ac, r: 'N555AA' }],
    [{ ...ac, flight: 'AAL124' }],
  ]) {
    expect(position(f, query, { now, ac: list }, now)).toBeUndefined();
  }
  expect(target(f, [{ ...report, status: 'arrived' }], now)).toBeUndefined();
  expect(typeof target(f, [{ ...report, callSign: undefined }], now)).toBe('string');
});

test('attachment parsing preserves separate GPX segments, rejects entity declarations and reverses KML coordinate order', () => {
  const gpx =
    '<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg><trkpt lat="37.62" lon="-122.38"/><trkpt lat="37" lon="-122"/></trkseg><trkseg><trkpt lat="34" lon="-119"/><trkpt lat="33.94" lon="-118.41"/></trkseg></trk></gpx>';
  expect(attachment(trip, gpx).track).toEqual({
    source: 'GPX',
    partial: true,
    paths: [
      [
        [37.62, -122.38],
        [37, -122],
      ],
      [
        [34, -119],
        [33.94, -118.41],
      ],
    ],
  });
  expect(() => attachment(trip, '<!DOCTYPE gpx [<!ENTITY test "x">]>' + gpx)).toThrow();
  expect(() => attachment(trip, gpx.replace('37.62', '91'))).toThrow();
  const kml = `<kml xmlns:gx="http://www.google.com/kml/ext/2.2"><gx:Track>
    <when>${trip.takeoff}</when><when>2025-12-31T23:40:00Z</when>
    <gx:coord>-122.38 37.62 0</gx:coord><gx:coord>-122 37 1000</gx:coord></gx:Track></kml>`;
  const wrongEnd = attachment(trip, kml);
  expect(wrongEnd.state).toBe('review');
  expect(wrongEnd.candidates?.[0].paths[0][0]).toEqual([37.62, -122.38, start]);
});

test('offline samples break at the antimeridian without changing the stored observations', () => {
  const path: Point[] = [
    [10, 179, 1],
    [10, -179, 2],
  ];
  const track = compact({ paths: [path], source: 'GPX', partial: true });
  expect(track.paths).toEqual([
    [
      [10, 179, 1],
      [10, 180],
    ],
    [
      [10, -180],
      [10, -179, 2],
    ],
  ]);
  expect(path).toEqual([
    [10, 179, 1],
    [10, -179, 2],
  ]);
});

test('every arrived source queues for the archive without a live feed and survives a provider switch', async () => {
  using db = new Database(':memory:', { strict: true });
  const store = createStore(db, 'test');
  // A just-landed flight is inside the three-hour wait for its daily archive, even across UTC midnight.
  const now = Date.now();
  const takeoff = new Date(now - 70 * minute).toISOString();
  const landing = new Date(now - 10 * minute).toISOString();
  const flights = flightSchema.shape.source.options.map((source) => ({
    ...trip, id: crypto.randomUUID(), source, takeoff, landing, date: localParts(takeoff, trip.from).date,
  }));
  const planned: Flight = { ...trip, source: 'flightaware', outcome: 'planned', takeoff: undefined, landing: undefined };
  store.replace([...flights, planned]);
  const tracker = createTracker(db, store, undefined, true);
  await tracker.tick();
  const tracks = tracker.list();
  for (const flight of flights) expect(tracks[flight.id].state).toBe('queued');
  expect(tracks[planned.id]).toMatchObject({ state: 'missing', remoteDisabled: true });
  const saved = flights.find((f) => f.source === 'flightaware')!;
  tracker.stop();
  const switched = createTracker(db, store, () => ({}), true);
  expect(switched.read(saved.id)?.state).toBe('queued');
  await switched.change(saved.id, { action: 'skip' });
  await switched.tick();
  expect(switched.read(saved.id)?.state).toBe('missing');
  await switched.change(saved.id, { action: 'retry' });
  expect(switched.read(saved.id)?.state).toBe('queued');
});

test('same-ID uploads, archive schedules and restores stay with their own account', async () => {
  using db = new Database(':memory:', { strict: true });
  const first = createStore(db, 'first');
  const second = createStore(db, 'second');
  first.replace([trip]);
  second.replace([trip]);
  const a = createTracker(db, first, undefined, true);
  const b = createTracker(db, second, undefined, true);
  await a.change(trip.id, { action: 'retry' });
  const queued = a.backup();
  expect(queued.records[0].days).toMatchObject([{ date: '2025-12-31' }, { date: '2026-01-01' }]);
  expect(b.read(trip.id)).toBeUndefined();
  const xml = '<kml><LineString><coordinates>-122.38,37.62 -118.41,33.94</coordinates></LineString></kml>';
  await b.change(trip.id, { action: 'upload', xml });
  await b.tick();
  const uploaded = b.backup();
  expect(uploaded.records[0].days).toEqual([]);
  expect(a.backup()).toEqual(queued);
  a.restore({ version: 1, records: [] });
  expect(b.list()[trip.id].track?.source).toBe('KML');
  a.restore(queued);
  b.restore(uploaded);
  expect(a.backup()).toEqual(queued);
  second.replace([]);
  expect(b.list()).toEqual({});
  expect(a.backup()).toEqual(queued);
});

test('a stopped tracker cannot start a queued recording or erase a saved track on provider switch', async () => {
  using db = new Database(':memory:', { strict: true });
  const store = createStore(db, 'test');
  const planned: Flight = {
    ...trip,
    outcome: 'planned',
    source: 'aerodatabox',
    takeoff: new Date(Date.now() - minute).toISOString(),
    landing: undefined,
  };
  store.replace([planned]);
  const old = createTracker(db, store, () => ({}), true);
  const queued = old.tick();
  old.stop();
  await queued;
  await old.tick();
  expect(old.backup().records).toEqual([]);
  const current = createTracker(db, store, undefined, true);
  current.restore({
    version: 1,
    records: [
      {
        id: trip.id,
        kind: 'live',
        aircraft: { hex: 'ab12cd', callSign: 'AAL123' },
        info: { state: 'recording', track: { source: 'adsb.lol', partial: true, paths: [outbound] } },
        days: [],
      },
    ],
  });
  store.replace([{ ...planned, source: 'flightaware' }]);
  await current.tick();
  expect(current.read(trip.id)).toMatchObject({ state: 'ready', track: { source: 'adsb.lol' } });
});

test('the host can still disable downloads without blocking owner uploads', async () => {
  using db = new Database(':memory:', { strict: true });
  const store = createStore(db, 'test');
  store.replace([{ ...trip, source: 'flightaware' }]);
  const tracker = createTracker(db, store, () => ({}), false);
  await tracker.tick();
  expect(tracker.read(trip.id)).toMatchObject({ state: 'missing', remoteDisabled: true });
  await expect(tracker.change(trip.id, { action: 'retry' })).rejects.toThrow('disabled');
  const xml = '<kml><LineString><coordinates>-122.38,37.62 -118.41,33.94</coordinates></LineString></kml>';
  await tracker.change(trip.id, { action: 'upload', xml });
  expect(tracker.list()[trip.id]).toMatchObject({ remoteDisabled: true, track: { source: 'KML' } });
});

test('an owner choice is bound to that candidate; backups keep full tracks and reject invalid restores atomically', async () => {
  const db = new Database(':memory:');
  try {
    const store = createStore(db, 'test');
    store.replace([trip]);
    const tracker = createTracker(db, store, () => ({}), true);
    const coords = Array.from({ length: 1200 }, (_, i) => `${i / 1200},1`).join(' ');
    const xml = `<kml><LineString><coordinates>${coords}</coordinates></LineString></kml>`;
    await tracker.change(trip.id, { action: 'upload', xml });
    const candidate = tracker.list()[trip.id].candidates?.[0];
    if (!candidate || !('key' in candidate)) throw new Error('Expected review of mismatched endpoints');
    await tracker.change(trip.id, { action: 'choose', key: candidate.key });
    expect(tracker.list()[trip.id].track?.paths[0].length).toBeLessThan(400);
    const full = tracker.backup();
    expect(full.records[0].info.track.paths[0]).toHaveLength(1200);
    await tracker.change(trip.id, { action: 'skip' });
    await expect(tracker.change(trip.id, { action: 'choose', key: candidate.key })).rejects.toThrow();
    tracker.restore(full);
    expect(tracker.list()[trip.id].track?.source).toBe('KML');
    full.records[0].info.track.paths[0][0][0] = 1000;
    expect(() => tracker.restore(full)).toThrow();
    expect(tracker.list()[trip.id].track?.paths[0][0]).toEqual([1, 0]);
    store.replace([]);
    expect(tracker.list()).toEqual({});
    expect(tracker.backup().records).toEqual([]);
  } finally {
    db.close();
  }
});
