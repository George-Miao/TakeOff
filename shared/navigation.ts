import { handlePattern, type Flight } from './model';

export const paths = {
  flights: '/flights',
  logbook: '/logbook',
  settings: '/settings',
  profile: '/profile',
  profileLogbook: '/profile/logbook',
  trip: '/trip',
} as const;

const ownerPages: readonly string[] = ['/', paths.flights, paths.logbook, paths.settings];
export const flightRoute = `${paths.flights}/:flightId`;
export const tripSlugPattern = /^\d{8}-[A-Z0-9]{3,4}-[A-Z0-9]{3,4}(?:-(?:[2-9]|[1-9]\d+))?-[A-Za-z0-9_-]{8}$/;

// Use the first departure's local service day, not the UTC timestamp.
export function tripRoute(legs: readonly Flight[]) {
  const first = legs[0];
  return `${first.date.replaceAll('-', '')}-${first.from}-${legs[legs.length - 1].to}`;
}

export function profilePath(handle: string, logbook = false) {
  return `${paths.profile}/${handle.toLowerCase()}${logbook ? '/logbook' : ''}`;
}

export function publicPage(pathname: string) {
  if (pathname.startsWith(`${paths.profile}/`)) {
    const profile = /^\/profile\/([^/]+)(\/logbook)?$/.exec(pathname);
    if (profile && handlePattern.test(profile[1])) return profile[2] ? paths.profileLogbook : paths.profile;
  }
  if (pathname === paths.trip) return paths.trip;
  if (pathname.startsWith(`${paths.trip}/`) && tripSlugPattern.test(pathname.slice(paths.trip.length + 1))) return paths.trip;
}

export function flightPath(id?: string) {
  return id ? `${paths.flights}/${encodeURIComponent(id)}` : paths.flights;
}

// Only these pages can start from the offline shell. Shared pages must go to the server.
export function isOwnerPage(pathname: string) {
  return ownerPages.includes(pathname) || /^\/flights\/[^/]+$/.test(pathname);
}
