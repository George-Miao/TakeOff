import type { Flight, FlightData, Route } from '@shared/model';

export function ownerRoutes(flights: Flight[], tracks: FlightData['tracks']): Route[] {
  const routes: Route[] = [];
  const direct = new Set<string>();
  for (const flight of flights) {
    if (flight.outcome !== 'flown') continue;
    const { from } = flight;
    const to = flight.divertedTo ?? flight.to;
    const track = tracks[flight.id]?.track;
    if (track?.paths.some((path) => path.length > 1)) {
      routes.push({ from, to, paths: track.paths });
    } else {
      // Drawing the same direct connection repeatedly adds no information.
      const key = from < to ? `${from}-${to}` : `${to}-${from}`;
      if (direct.has(key)) continue;
      direct.add(key);
      routes.push({ from, to });
    }
  }
  return routes;
}
