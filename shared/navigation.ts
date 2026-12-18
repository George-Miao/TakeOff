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
export const publicPages: readonly string[] = [paths.profile, paths.profileLogbook, paths.trip];
export const pageRoutes = [...ownerPages, flightRoute, ...publicPages];

export function flightPath(id?: string) {
  return id ? `${paths.flights}/${encodeURIComponent(id)}` : paths.flights;
}

// Only these pages can start from the offline shell. Shared pages must go to the server.
export function isOwnerPage(pathname: string) {
  return ownerPages.includes(pathname) || /^\/flights\/[^/]+$/.test(pathname);
}
