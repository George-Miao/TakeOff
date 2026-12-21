import { expect, test } from 'bun:test';
import { matchPath } from 'react-router';
import { flightPath, flightRoute, isOwnerPage, profilePath, publicPage } from '../shared/navigation';

test('a public profile is handle-specific and never a legacy global or nested private path', () => {
  expect(profilePath('Air_Miles-1', true)).toBe('/profile/air_miles-1/logbook');
  expect(publicPage('/profile/Air_Miles-1')).toBe('/profile');
  expect(publicPage('/profile/sky/logbook')).toBe('/profile/logbook');
  for (const path of ['/profile', '/profile/logbook', '/profile/LOGBOOK', '/profile/ab', '/profile/fly/settings', '/profile/%2Fme']) {
    expect(publicPage(path)).toBeUndefined();
  }
});

test('a flight notification opens the same record online or from the offline shell', () => {
  const id = '0203bc56-7d56-4211-9cb1-1fb01102b4ef';
  const path = flightPath(id);
  expect(matchPath(flightRoute, path)?.params.flightId).toBe(id);
  expect(isOwnerPage(path)).toBe(true);
  expect(flightPath()).toBe('/flights');
});

test('only complete dated trip routes with a URL-safe suffix open the public trip page', () => {
  for (const path of [
    '/trip/20260506-LHR-HND-r7_T-9Lp',
    '/trip/20260506-LHR-HND-2-r7_T-9Lp',
    '/trip/20260506-EGLL-RJTT-10-r7_T-9Lp',
  ]) {
    expect(publicPage(path)).toBe('/trip');
    expect(isOwnerPage(path)).toBe(false);
  }
  for (const suffix of [
    '', '-2', '-0-r7_T-9Lp', '-1-r7_T-9Lp', '-02-r7_T-9Lp',
    '-r7_T-9L', '-r7_T-9Lpz', '-r7+T-9Lp', '-r7_T-9Lp/other',
  ]) {
    expect(publicPage(`/trip/20260506-LHR-HND${suffix}`)).toBeUndefined();
  }
});

test('the offline shell covers owner deep links but never public, API or unknown paths', () => {
  for (const path of ['/', '/flights', '/logbook', '/settings']) expect(isOwnerPage(path)).toBe(true);
  for (const path of ['/profile', '/profile/logbook', '/trip', '/api/trip', '/api/profile', '/api/overview', '/logbook.csv', '/flights/a/b', '/missing']) {
    expect(isOwnerPage(path)).toBe(false);
  }
});
