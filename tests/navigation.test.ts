import { expect, test } from 'bun:test';
import { matchPath } from 'react-router';
import { flightPath, flightRoute, isOwnerPage, publicPage } from '../shared/navigation';

test('a flight notification opens the same record online or from the offline shell', () => {
  const id = '0203bc56-7d56-4211-9cb1-1fb01102b4ef';
  const path = flightPath(id);
  expect(matchPath(flightRoute, path)?.params.flightId).toBe(id);
  expect(isOwnerPage(path)).toBe(true);
  expect(flightPath()).toBe('/flights');
});

test('only complete dated trip routes open the public trip page', () => {
  for (const path of ['/trip/20260506-LHR-HND', '/trip/20260506-LHR-HND-2', '/trip/20260506-EGLL-RJTT-10']) {
    expect(publicPage(path)).toBe('/trip');
    expect(isOwnerPage(path)).toBe(false);
  }
  for (const suffix of ['-0', '-1', '-02', '-abc', '/other']) {
    expect(publicPage(`/trip/20260506-LHR-HND${suffix}`)).toBeUndefined();
  }
});

test('the offline shell covers owner deep links but never public, API or unknown paths', () => {
  for (const path of ['/', '/flights', '/logbook', '/settings']) expect(isOwnerPage(path)).toBe(true);
  for (const path of ['/profile', '/profile/logbook', '/trip', '/api/trip', '/api/profile', '/api/overview', '/logbook.csv', '/flights/a/b', '/missing']) {
    expect(isOwnerPage(path)).toBe(false);
  }
});
