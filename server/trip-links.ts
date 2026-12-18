import type { Database } from 'bun:sqlite';
import { z } from 'zod';
import { start } from '../shared/journeys';
import type { Flight } from '../shared/model';
import { paths } from '../shared/navigation';

export const tripLinkRequest = z.strictObject({
  action: z.enum(['status', 'create', 'revoke']),
  ids: z.array(z.uuid()).min(1).describe('All flight IDs in this trip, from get_flight.trip.legs.'),
});

export function createTripLinks(db: Database, flight: (id: string) => Flight | undefined) {
  db.run('CREATE TABLE IF NOT EXISTS trip_links (trip TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE)');
  const key = "COALESCE(json_extract(body, '$.tripId'), id)";
  db.run(`CREATE INDEX IF NOT EXISTS flights_by_trip ON flights(${key}) WHERE body IS NOT NULL`);
  const members = db.query<{ body: string }, [string]>(
    `SELECT body FROM flights WHERE body IS NOT NULL AND ${key} = ?`,
  );
  const byToken = db.query<{ trip: string }, [string]>('SELECT trip FROM trip_links WHERE token = ?');
  const byTrip = db.query<{ token: string }, [string]>('SELECT token FROM trip_links WHERE trip = ?');
  const issue = db.query('INSERT INTO trip_links (trip, token) VALUES (?, ?)');
  const revoke = db.query('DELETE FROM trip_links WHERE trip = ?');

  function visible(trip: string) {
    const legs: Flight[] = [];
    for (const { body } of members.iterate(trip)) {
      const leg: Flight = JSON.parse(body);
      if (leg.hidden) return;
      legs.push(leg);
    }
    return legs.length ? legs : undefined;
  }

  const manage = db.transaction((origin: string, { action, ids }: z.infer<typeof tripLinkRequest>) => {
    const first = flight(ids[0]);
    if (!first) return;
    const trip = first.tripId ?? first.id;
    const legs = visible(trip);
    // Never publish a newly joined leg that wasn't in the owner's selection.
    const selected = new Set(ids);
    if (!legs || legs.length !== ids.length || legs.some((leg) => !selected.has(leg.id))) return;
    if (action === 'revoke') {
      revoke.run(trip);
      return { url: null };
    }
    let token = byTrip.get(trip)?.token;
    if (action === 'create' && !token) {
      token = crypto.randomUUID();
      issue.run(trip, token);
    }
    // Keep the bearer value out of browser requests for the page and proxy access logs.
    return { url: token ? `${origin}${paths.trip}#${token}` : null };
  });

  return {
    manage: manage.immediate,
    read: db.transaction((token: string) => {
      const link = byToken.get(token);
      return link && visible(link.trip)?.sort((a, b) => start(a) - start(b));
    }),
    // Invalidate both sides inside the flight write transaction, even on a merge into an existing key.
    changing(before?: Flight, after?: Flight) {
      const from = before && (before.tripId ?? before.id);
      const to = after && (after.tripId ?? after.id);
      if (from && from !== to) revoke.run(from);
      if (to && (from !== to || after?.hidden)) revoke.run(to);
    },
    clear() { db.run('DELETE FROM trip_links'); },
  };
}
