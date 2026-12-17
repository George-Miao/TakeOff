import { expect, test } from 'bun:test';
import { airport, distanceKm, findAirports, localParts, toInstant } from '../shared/airports';

test('local entry does not guess a DST fold, shift a gap or normalize an invalid date', () => {
  expect(toInstant('2025-11-02', '01:30', 'JFK')).toBeUndefined();
  expect(toInstant('2025-03-09', '02:30', 'JFK')).toBeUndefined();
  expect(toInstant('2025-02-29', '11:00', 'JFK')).toBeUndefined();
  expect(toInstant('2025-03-09', '01:30', 'JFK')).toBe('2025-03-09T06:30:00.000Z');
  expect(toInstant('2025-03-09', '03:30', 'JFK')).toBe('2025-03-09T07:30:00.000Z');
});

test('airport-local time respects fractional offsets and year boundaries', () => {
  expect(toInstant('2026-01-01', '0:15:30', 'KTM')).toBe('2025-12-31T18:30:30.000Z');
  expect(localParts('2025-12-31T23:45:00-08:00', 'CXI')).toEqual({ date: '2026-01-01', time: '21:45' });
  expect(localParts('2025-12-31T23:45:00-08:00', 'HNL')).toEqual({ date: '2025-12-31', time: '21:45' });
});

test('metro codes are searchable groups, not airports with invented zones or distances', () => {
  expect(findAirports('tyo').map((a) => a.code)).toEqual(expect.arrayContaining(['NRT', 'HND']));
  expect(findAirports('Haneda').map((a) => a.code)).toContain('HND');
  expect(findAirports('montreal').map((a) => a.code)).toContain('YUL');
  expect(findAirports(' rjtt ')[0]?.code).toBe('HND');
  expect(airport('TYO')).toBeUndefined();
  expect(toInstant('2025-05-01', '10:00', 'TYO')).toBeUndefined();
  expect(localParts('2025-05-01T18:00:00-07:00', 'TYO')).toEqual({ date: '2025-05-02', time: '01:00' });
  expect(distanceKm('JFK', 'TYO')).toBeUndefined();
});

test('a transpacific distance takes the short arc across the date line', () => {
  const km = distanceKm('HNL', 'NRT')!;
  expect(km).toBeGreaterThan(6100);
  expect(km).toBeLessThan(6200);
  expect(distanceKm('RJAA', 'PHNL')).toBeCloseTo(km, 6);
});

test('regional feeds can distinguish neighboring airport jurisdictions', () => {
  expect(['PVG', 'HKG', 'MFM', 'TPE', 'SJU', 'STT'].map((code) => airport(code)?.country)).toEqual([
    'CN',
    'HK',
    'MO',
    'TW',
    'PR',
    'VI',
  ]);
});
