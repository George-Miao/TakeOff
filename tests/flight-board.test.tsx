import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { FlightBoard } from '@/travel/Board';
import { FlightNumber } from '@/travel/Itinerary';
import type { Flight, Provider, Report } from '@shared/model';

const flight: Flight = {
  id: crypto.randomUUID(),
  date: '2027-03-15',
  from: 'JFK',
  to: 'LHR',
  number: 'BA178',
  source: 'byair',
  outcome: 'planned',
  departure: '2027-03-15T14:30:00Z',
};

test('codeshare logos follow the displayed IATA or ICAO number, including digit-bearing carriers', () => {
  const label = (number: string) => renderToStaticMarkup(
    <FlightNumber flight={{ ...flight, number, operatingNumber: 'DL123' }} />,
  );
  expect(label('KE717')).toContain('Korean Air');
  expect(label('kal-0717')).toContain('Korean Air');
  expect(label('3U 8888')).toContain('Sichuan Airlines');
  expect(label('U2123')).toContain('easyJet');
  expect(label('ZZZ123')).not.toContain('Delta Air Lines');
});

function board(now: number, provider: Provider, reports?: Report[]) {
  const props = { flight, provider, reports, now, online: true };
  return renderToStaticMarkup(
    <FlightBoard {...props} open={() => { throw Error('Unexpected open'); }} refresh={async () => { throw Error('Unexpected refresh'); }} />,
  );
}

test('upcoming flights omit future checks but still gate refresh by the provider window across DST', () => {
  const opens = Date.parse('2027-03-13T14:30:00Z');
  const early = board(opens - 1, 'FlightAware');
  expect(early).not.toContain('byAir');
  expect(early).not.toContain('FlightAware');
  expect(early).not.toContain('Refresh');
  expect(board(opens, 'FlightAware')).toContain('Refresh');
  expect(board(opens - 1, 'AeroDataBox')).toContain('Refresh');
});

test('a current report takes precedence over the saved itinerary and expires without losing refresh', () => {
  const at = '2027-03-13T15:00:00Z';
  const validUntil = '2027-03-13T16:00:00Z';
  const reports: Report[] = [{ source: 'FlightAware', at, fetched: at, validUntil, gate: 'B42' }];
  const fresh = board(Date.parse(at), 'FlightAware', reports);
  expect(fresh).toContain('B42');
  const expired = board(Date.parse(validUntil), 'FlightAware', reports);
  expect(expired).not.toContain('B42');
  expect(expired).not.toContain('byAir');
  expect(expired).toContain('FlightAware');
  expect(expired).toContain('Refresh');
});
