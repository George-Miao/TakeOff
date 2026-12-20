import { describe, expect, test } from 'bun:test';
import { parseCsv } from '@shared/import/csv';
import { readFlight } from '@shared/import/flight';
import { compare, planImport, type Choice } from '@shared/import/review';

const now = Date.parse('2026-02-01T12:00:00Z');
const legacy =
  'Flight Date,Flight Code,Departure Airport Code,Arrival Airport Code,Departure Time,Arrival Time,Booking Code,Seat Number,Seat Type,Seat Class,Purpose,Notes,Ownership,byAir Flight ID,byAir Codeshare ID';
const current =
  'Flight Code,Departure Airport Code,Arrival Airport Code,Ownership,byAir Flight ID,byAir Codeshare ID,Scheduled Departure,Scheduled Arrival,Actual Departure,Actual Arrival';
const flighty = 'Date,Airline,Flight,From,To,Gate Departure (Scheduled),Canceled,Flight Flighty ID,Notes';
function readRows(csv: string) {
  return parseCsv(csv).map((input) => readFlight(input, now));
}

describe('flight history CSV', () => {
  test('scheduled terminals survive byAir and Flighty imports independently of gates and missing values', () => {
    const [byAir] = readRows(
      `${current},Departure Terminal,Arrival Terminal,Departure Gate\nKE84,JFK,ICN,mine,123,,2027-03-15 10:30,,,, 1 ,T2,07A`,
    );
    expect(byAir.flight).toMatchObject({ departureTerminal: '1', arrivalTerminal: 'T2', departureGate: '07A' });
    const [booking] = readRows(
      `${flighty},Terminal Departure (Scheduled),Arrival Gate\n2027-03-15,JL,913,HND,OKA,2027-03-15T10:30,false,abc,,1,B2`,
    );
    expect(booking.flight?.departureTerminal).toBe('1');
    expect(booking.flight?.arrivalTerminal).toBeUndefined();
    expect(booking.flight?.arrivalGate).toBe('B2');
    expect(booking.flight?.departureGate).toBeUndefined();
  });

  test('Flighty keeps schedule, gate, runway and diversion clocks distinct, including quoted multiline notes', () => {
    const [record] = readRows(
      '\uFEFFDate,Airline,Flight,From,To,Canceled,Diverted To,Gate Departure (Scheduled),Gate Departure (Actual),Take off (Scheduled),Take off (Actual),Landing (Scheduled),Landing (Actual),Gate Arrival (Scheduled),Gate Arrival (Actual),Aircraft Type Name,Tail Number,Seat,Cabin Class,Notes,Flight Flighty ID\r\n' +
      '2025-06-14,UAL,918,SFO,JFK,false,ORD,2025-06-14T07:00,2025-06-14T07:12,2025-06-14T07:15,2025-06-14T07:31:49,2025-06-14T15:10,2025-06-14T13:15,2025-06-14T15:30,2025-06-14T13:23,Boeing 737,N11111,"12A, Window",Economy,"First ""leg""\r\nSecond line",export-1\r\n',
    );
    expect(record.flight).toMatchObject({
      source: 'flighty',
      sourceId: 'export-1',
      number: 'UAL918',
      from: 'SFO',
      to: 'JFK',
      divertedTo: 'ORD',
      departure: '2025-06-14T14:00:00.000Z',
      actualDeparture: '2025-06-14T14:12:00.000Z',
      scheduledTakeoff: '2025-06-14T14:15:00.000Z',
      takeoff: '2025-06-14T14:31:49.000Z',
      scheduledLanding: '2025-06-14T19:10:00.000Z',
      landing: '2025-06-14T18:15:00.000Z',
      arrival: '2025-06-14T19:30:00.000Z',
      actualArrival: '2025-06-14T18:23:00.000Z',
      seat: '12A, Window',
      notes: 'First "leg"\r\nSecond line',
      registration: 'N11111',
    });
  });

  test('current byAir keeps origin service date across the date line, even with only one actual time', () => {
    const [record] = readRows(
      `${current}\nNH*123,HND,LAX,mine,123,456, 2025-06-03 00:30:15 ,2025-06-02 18:30,2025-06-03 00:50,`,
    );
    expect(record.flight).toMatchObject({
      source: 'byair',
      number: 'NH123',
      date: '2025-06-03',
      departure: '2025-06-02T15:30:15.000Z',
      arrival: '2025-06-03T01:30:00.000Z',
      actualDeparture: '2025-06-02T15:50:00.000Z',
    });
    expect(record.flight?.actualArrival).toBeUndefined();
  });

  test('legacy byAir suggests an overnight arrival in the destination DST regime and requires review', () => {
    const records = readRows(
      `${legacy}\n2025-03-08,AA2,LAX,JFK,21:00,06:00,,4A,window,business,business,,mine,f1,`,
    );
    const checked = compare(records, []);
    expect(planImport(checked, new Map()).flights).toEqual([]);
    const plan = planImport(checked, new Map<number, Choice>([[2, 'add']]));
    expect(plan.flights[0]).toMatchObject({
      departure: '2025-03-09T05:00:00.000Z',
      arrival: '2025-03-09T10:00:00.000Z',
      seat: '4A',
    });
    expect(plan.flights[0].actualArrival).toBeUndefined();
  });

  test('date-only flights survive without invented timestamps; ownership and cancellation gate inclusion', () => {
    const byAir = readRows(
      `${legacy}\n2020-01-01,,HND,LHR,,,,,,,,,mine,,\n2021-01-01,BA2,JFK,LHR,,,,,,,,,friend,,\n2022-01-01,BA3,JFK,LHR,,,,,,,,,,,`,
    );
    const others = readRows(`${flighty}\n2023-01-01,BA,4,LHR,JFK,,true,x,\n2027-01-01,AA,3,JFK,LAX,,false,y,`);
    const personal = planImport(compare(byAir, []), new Map());
    expect(personal.flights.map((flight) => flight.date)).toEqual(['2020-01-01']);
    expect(personal.flights[0].departure).toBeUndefined();
    expect(personal.flights[0].arrival).toBeUndefined();
    expect(personal.rows[1].skipped).toContain('Ownership');
    expect(personal.rows[2].attention).toBe(true);
    expect(planImport(compare(others, []), new Map()).flights.map((flight) => flight.outcome)).toEqual([
      'canceled',
    ]);
  });

  test('ambiguous and nonexistent local clocks are not guessed, but explicit offsets resolve a repeated hour', () => {
    const records = readRows(
      `${flighty}\n2025-11-02,AA,1,JFK,LAX,2025-11-02T01:30,false,a,\n2025-03-09,AA,2,JFK,LAX,2025-03-09T02:30,false,b,\n2025-11-02,AA,3,JFK,LAX,2025-11-02T01:30-05:00,false,c,`,
    );
    const plan = planImport(compare(records, []), new Map());
    expect(plan.attention).toBe(2);
    expect(plan.flights.map((flight) => flight.departure)).toEqual(['2025-11-02T06:30:00.000Z']);
  });

  test('unknown airports, impossible dates and extra cells stay out until corrected', () => {
    const records = readRows(
      `${flighty}\n2025-01-01,AA,17,XXXXX,LAX,2025-01-01T11:00,false,a,\n2025-02-29,AA,18,JFK,LAX,,false,b,\n2025-01-02,AA,20,JFK,LAX,,false,c,unquoted,comma`,
    );
    const plan = planImport(compare(records, []), new Map());
    expect(plan.flights).toEqual([]);
    expect(plan.rows[0].skipped).toContain('XXXXX');
    expect(plan.rows[1].skipped).toContain('YYYY-MM-DD');
    expect(plan.rows[2].skipped).toContain('columns');
    const { input } = records[0];
    const fixed = readFlight({ ...input, values: { ...input.values, from: 'JFK' } }, now);
    expect(fixed.flight?.departure).toBe('2025-01-01T16:00:00.000Z');
  });
});

describe('import conflicts', () => {
  test('identical rows and reimports are idempotent; a marketing code change is not a second leg by default', () => {
    const csv = `${flighty}\n2025-02-15,DAL,9170,SAN,AMS,2025-02-15T13:55,false,a,\n2025-02-15,DAL,9170,SAN,AMS,2025-02-15T13:55,false,a,\n2025-02-15,KLM,9170,SAN,AMS,2025-02-15T13:55,false,b,`;
    const records = readRows(csv);
    const initial = planImport(compare(records, []), new Map());
    expect(initial.flights.map((flight) => flight.number)).toEqual(['DAL9170']);
    expect(initial.rows[1].duplicate?.row).toBe(2);
    expect(initial.rows[2].skipped).toContain('codeshare');
    const repeated = planImport(compare(readRows(csv), initial.flights), new Map());
    expect(repeated.flights).toEqual([]);
    expect(repeated.rows[0].duplicate?.flight.id).toBe(initial.flights[0].id);
  });

  test('byAir zero IDs do not merge unrelated flights or mask a real codeshare', () => {
    const records = readRows(
      `${current}\nBA1,LHR,JFK,mine,123,0,2025-01-10 10:00,,,\nBA2,JFK,LHR,mine,456,0,2025-01-14 12:00,,,\nAA3,DFW,SFO,mine,0,789,2025-02-01 14:00,,,`,
    );
    const plan = planImport(compare(records, []), new Map());
    expect(plan.flights.map((flight) => flight.sourceId)).toEqual(['123', '456', '789']);
    const alias = readRows(`${current}\nAA4,DFW,SFO,mine,789,0,2025-02-02 14:00,,,`);
    expect(planImport(compare(alias, plan.flights), new Map()).rows[0].skipped).toContain('export ID');
  });

  test('a byAir codeshare ID and operating aliases catch possible matches even with changed times', () => {
    const [initial] = readRows(`${current}\nBA1,LHR,JFK,mine,abc,,2024-02-01 10:00,,,`);
    const [changed] = readRows(`${current}\nAA5,LHR,JFK,mine,def,abc,2024-02-02 11:00,,,`);
    const saved = { ...initial.flight!, operatingNumber: 'AA5' };
    const changedDay = planImport(compare([changed], [saved]), new Map());
    expect(changedDay.flights).toEqual([]);
    expect(changedDay.rows[0].skipped).toContain('export ID');
    const alias = readRows(`${flighty}\n2024-02-01,AA,005,LHR,JFK,2024-02-01T11:00,false,x,`);
    expect(planImport(compare(alias, [saved]), new Map()).rows[0].skipped).toContain('Operating flight');
  });

  test('an explicit update keeps the saved identity and privacy; newer edits invalidate that choice', () => {
    const records = readRows(`${flighty}\n2025-01-01,BA,1,LHR,JFK,,false,f1,exported`);
    const saved = {
      ...records[0].flight!,
      id: '4cf36f32-06c0-42c9-9236-ec670b5d3656',
      notes: 'my note',
      hidden: true,
      muted: true,
      checkFrequency: 'low' as const,
      tripId: '5a4a4d43-80d6-4064-a8cd-c7320788b34f',
    };
    const checked = compare(records, [saved]);
    expect(planImport(checked, new Map()).flights).toEqual([]);
    const choice = new Map<number, Choice>([[2, saved]]);
    expect(planImport(checked, choice).flights[0]).toMatchObject({
      id: saved.id,
      tripId: saved.tripId,
      hidden: true,
      muted: true,
      checkFrequency: 'low',
      notes: 'exported',
    });
    expect(planImport(compare(records, [{ ...saved, checkFrequency: 'high' }]), choice).flights).toEqual([]);
    const newer = compare(records, [{ ...saved, notes: 'new edit' }]);
    expect(planImport(newer, choice).flights).toEqual([]);
  });
});
