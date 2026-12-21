import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { FlightBoard, FlightRow, Timeline } from '@/travel/Board';
import { publicTrip } from '../server/profile';
import { FlightNumber } from '@/travel/Itinerary';
import { canRefresh } from '@/travel/review';
import type { Flight, Report } from '@shared/model';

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

function board(now: number, reports?: Report[]) {
  return renderToStaticMarkup(<FlightBoard flight={flight} reports={reports} now={now} />);
}

test.each([false, true])('arrival shows the local day offset from the flight date (detail: %p)', (detail) => {
  const show = (leg: Partial<Flight>) => renderToStaticMarkup(
    <FlightBoard flight={{ ...flight, ...leg }} now={Date.parse('2027-03-15T10:00:00Z')} detail={detail} />,
  ).replace(/<[^>]+>/g, '');
  const sameDay = show({ arrival: '2027-03-15T21:00:00Z' });
  expect(sameDay).toContain('21:00');
  expect(sameDay).not.toMatch(/21:00[+-]/);
  expect(show({ to: 'ICN', arrival: '2027-03-16T07:15:00Z' })).toContain('16:15+1');

  // Tokyo has already crossed midnight twice, even though these UTC dates are one day apart.
  const delayed = show({
    to: 'HND', actualDeparture: '2027-03-16T04:30:00Z', actualArrival: '2027-03-16T15:30:00Z',
    scheduledLanding: '2027-03-16T14:30:00Z', landing: '2027-03-16T15:20:00Z',
  });
  expect(delayed).toContain('00:30+2');
  expect(delayed).not.toMatch(/00:30[+]1|00:20[+]2/);
  if (detail) {
    expect(sameDay).not.toContain('Mar 2027');
    expect(delayed).not.toContain('Mar 2027');
    expect(show({ to: 'HND', landing: '2027-03-15T15:20:00Z' })).toContain('00:20+1');
  } else {
    expect(sameDay.match(/Mar 2027/g)).toHaveLength(1);
    expect(delayed).not.toContain('17 Mar 2027');
  }
  expect(show({ from: 'HND', to: 'LAX', departure: '2027-03-14T15:30:00Z', arrival: '2027-03-15T01:30:00Z' }))
    .toContain('18:30-1');
});

test('on-time, unpaired and diverted runway events do not imply a delay', () => {
  const show = (leg: Partial<Flight>) => renderToStaticMarkup(
    <FlightBoard flight={{ ...flight, ...leg }} now={Date.parse('2027-03-15T22:00:00Z')} detail />,
  ).replace(/<[^>]+>/g, '');
  const takeoff = '2027-03-15T14:50:00Z';
  const landing = '2027-03-15T21:00:00Z';
  const onTime = show({ scheduledTakeoff: takeoff, takeoff, scheduledLanding: landing });
  expect(onTime).toContain('Takeoff10:50');
  expect(onTime).toContain('Landing21:00');
  expect(onTime).not.toMatch(/early|late/);
  const diverted = show({ takeoff, scheduledLanding: landing, landing: '2027-03-15T21:20:00Z', divertedTo: 'CDG' });
  expect(diverted).toContain('CDG22:20');
  expect(diverted).not.toMatch(/early|late/);
});

test('progress counts whole minutes since actual departure, not the scheduled time', () => {
  const leg = { ...flight, actualDeparture: '2027-03-15T15:00:00Z', arrival: '2027-03-15T21:00:00Z' };
  const show = (time: string) => renderToStaticMarkup(<FlightBoard flight={leg} now={Date.parse(time)} />);
  expect(show('2027-03-15T14:59:00Z')).not.toContain('role="progressbar"');
  const airborne = show('2027-03-15T17:13:59Z');
  expect(airborne).toContain('>2h13m<');
  expect(airborne).toContain('aria-valuetext="2h13m"');
  expect(show(leg.arrival)).not.toContain('role="progressbar"');
});

test('terminal updates supersede only their own airport and expire back to the booking or estimate', () => {
  const at = '2027-03-15T11:00:00Z';
  const validUntil = '2027-03-15T12:00:00Z';
  const booked = { ...flight, operatingNumber: 'KAL084', to: 'ICN', departureTerminal: 'T7' };
  const live: Report = { source: 'FlightAware', at, fetched: at, validUntil, terminal: '4', gate: 'A2' };
  const show = (time: string, report: Report) => renderToStaticMarkup(
    <FlightBoard flight={booked} reports={[report]} now={Date.parse(time)} />,
  );
  const departure = show(at, live);
  expect(departure).toContain('Terminal 4');
  expect(departure).toContain('A2');
  expect(departure).not.toContain('Terminal 7');
  expect(departure).toContain('Terminal 2');
  const arrival = show(at, { ...live, terminal: undefined, arrivalTerminal: 'Terminal 3' });
  expect(arrival).toContain('Terminal 7');
  expect(arrival).toContain('Terminal 3');
  expect(arrival).not.toContain('Terminal 2');
  const expired = show(validUntil, live);
  expect(expired).toContain('Terminal 7');
  expect(expired).toContain('Terminal 2');
  expect(expired).not.toContain('Terminal 4');
  expect(expired).not.toContain('A2');
});

test('live gates override only their own stop and expire back to the saved gate', () => {
  const at = '2027-03-15T11:00:00Z';
  const validUntil = '2027-03-15T12:00:00Z';
  const booked = { ...flight, departureGate: 'D07', arrivalGate: 'B58' };
  const live: Report = { source: 'FlightAware', at, fetched: at, validUntil, arrivalGate: 'C12' };
  const show = (time: string, leg: Flight = booked) => renderToStaticMarkup(
    <FlightBoard flight={leg} reports={[live]} now={Date.parse(time)} />,
  );
  const current = show(at);
  expect(current).toContain('D07');
  expect(current).toContain('C12');
  expect(current).not.toContain('B58');
  const expired = show(validUntil);
  expect(expired).toContain('B58');
  expect(expired).not.toContain('C12');
  expect(show(validUntil, { ...booked, divertedTo: 'CDG' })).not.toContain('B58');
});

test('a linked connection shows both airport updates and falls back to its own booking on expiry', () => {
  const at = '2027-03-15T19:00:00Z';
  const validUntil = '2027-03-15T19:10:00Z';
  const next: Flight = {
    ...flight, id: crypto.randomUUID(), number: 'BA304', from: 'LHR', to: 'CDG',
    departure: '2027-03-15T18:30:00Z', arrival: '2027-03-15T20:00:00Z',
    departureGate: 'A12', arrivalGate: 'H1', departureTerminal: '5', arrivalTerminal: '2B',
  };
  const live: Report = {
    source: 'FlightAware', at, fetched: at, validUntil, status: 'airborne',
    actualDeparture: '2027-03-15T18:45:00Z', arrival: '2027-03-15T19:55:00Z',
    terminal: '3', gate: 'D4', arrivalGate: 'H7', arrivalTerminal: '2D',
  };
  const legs = publicTrip([flight, next], { [next.id]: [live] }, 'link', Date.parse(at));
  const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const now = Date.parse(at);
  for (const html of [
    renderToStaticMarkup(<FlightBoard flight={legs[1]} now={now} />),
    renderToStaticMarkup(<Timeline trips={[legs]} now={now} />),
  ]) {
    expect(text(html)).toMatch(/Airborne.*LHR.*15m late.*Gate D4 Terminal 3.*CDG.*5m early.*Gate H7 Terminal 2D/);
    expect(html).not.toMatch(/BA304|FlightAware|A12|Terminal 2B/);
  }
  const expired = renderToStaticMarkup(<Timeline trips={[legs]} now={Date.parse(validUntil)} />);
  expect(text(expired)).toMatch(/Gate A12 Terminal 5.*Gate H1 Terminal 2B/);
  expect(text(expired)).not.toMatch(/Airborne|late|early|D4|H7|Terminal 2D/);
});

test('timeline shares dates across trips but only shows layovers within a trip', () => {
  const next = { ...flight, id: 'next', date: '2027-03-16', from: 'LHR', to: 'CDG', number: 'BA304' };
  const separate = { ...flight, id: 'separate', number: 'DL123' };
  const html = renderToStaticMarkup(<Timeline trips={[[flight, next], [separate]]} now={0} />);
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  expect(text).toMatch(/15 Mar 2027.*BA178.*DL123.*16 Mar 2027.*at LHR.*BA304/);
  expect(text.match(/Mar 2027/g)).toHaveLength(2);
  expect(text).not.toContain('to JFK');
});

test('usual terminals follow the operator and route, not the ticketing airline or past flights', () => {
  const show = (leg: Partial<Flight>) => renderToStaticMarkup(
    <FlightBoard flight={{ ...flight, ...leg }} now={Date.parse('2027-03-13T00:00:00Z')} detail />,
  );
  const codeshare = show({ from: 'KJFK', to: 'ICN', operatingNumber: 'kal-0084' });
  expect(codeshare).toContain('Terminal 1');
  expect(codeshare).toContain('Terminal 2');
  expect(codeshare).not.toContain('Terminal 8');
  expect(show({ operatingNumber: 'ZZZ7' })).not.toContain('Terminal ');
  expect(show({ number: 'JL913', from: 'HND', to: 'OKA' })).toContain('Terminal 1');
  expect(show({ number: 'JL12', from: 'HND' })).toContain('Terminal 3');
  expect(show({ number: 'NH109', from: 'SFO', to: 'HND' })).not.toContain('Terminal ');
  expect(show({ outcome: 'flown' })).not.toContain('Terminal ');
  expect(show({ outcome: 'canceled' })).not.toContain('Terminal ');
  expect(show({ divertedTo: 'CDG', arrivalTerminal: '5' })).not.toContain('Terminal 5');
});

test('manual checks respect the FlightAware window across DST and leave regional feeds available', () => {
  const opens = Date.parse('2027-03-13T14:30:00Z');
  const unnumbered = { ...flight, number: '' };
  expect(canRefresh(flight, 'FlightAware', opens - 1)).toBe(false);
  expect(canRefresh(flight, 'FlightAware', opens)).toBe(true);
  expect(canRefresh(unnumbered, 'FlightAware', opens)).toBe(false);
  expect(canRefresh({ ...flight, source: 'aerodatabox' }, 'FlightAware', opens)).toBe(false);
  expect(canRefresh({ ...flight, outcome: 'flown' }, 'FlightAware', opens)).toBe(false);
  expect(canRefresh(unnumbered, 'AeroDataBox', opens - 1)).toBe(true);
  expect(canRefresh(flight, 'None', opens)).toBe(false);
  expect(board(opens - 1)).not.toContain('FlightAware');
  expect(board(opens)).not.toContain('FlightAware');
});

test('airport updates keep the gate, timestamp and advisory without naming the feeds', () => {
  const at = '2027-03-15T13:00:00Z';
  const times = { at, fetched: at, validUntil: '2027-03-15T13:05:00Z' };
  const reports: Report[] = [
    { source: 'Avinor', ...times, gate: 'F16', status: 'canceled', context: 'Local board notice' },
    { source: 'AeroDataBox', ...times, gate: 'G17', status: 'boarding' },
    { source: 'FAA', ...times, context: 'Weather delays at JFK' },
  ];
  const now = Date.parse(at) + 60_000;
  const row = renderToStaticMarkup(<FlightRow flight={flight} reports={reports} now={now} />);
  expect(row).toContain('G17');
  expect(row).toContain('1 min ago');
  expect(row).toContain('Boarding');
  expect(row).not.toMatch(/avinor|aerodatabox|faa|F16/i);
  const summary = board(now, reports);
  expect(summary).toContain('Weather delays at JFK');
  expect(summary).not.toMatch(/avinor|aerodatabox|faa|Local board notice/i);
});

test('a live gate is shown without a provider footer and disappears when the report expires', () => {
  const at = '2027-03-13T15:00:00Z';
  const validUntil = '2027-03-13T16:00:00Z';
  const reports: Report[] = [{ source: 'FlightAware', at, fetched: at, validUntil, gate: 'B42' }];
  const fresh = board(Date.parse(at), reports);
  expect(fresh).toContain('B42');
  expect(fresh).not.toContain('FlightAware');
  const expired = board(Date.parse(validUntil), reports);
  expect(expired).not.toContain('B42');
  expect(expired).not.toContain('byAir');
  expect(expired).not.toContain('FlightAware');
  expect(expired).not.toContain('Refresh');
});
