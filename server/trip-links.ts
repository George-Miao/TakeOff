import type { Database } from 'bun:sqlite';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { start } from '../shared/journeys';
import type { Flight } from '../shared/model';
import { paths, tripRoute, tripSlugPattern } from '../shared/navigation';

export const tripLinkRequest = z.strictObject({
  action: z.enum(['status', 'create', 'revoke']),
  ids: z.array(z.uuid()).min(1).describe('All flight IDs in this trip, from get_flight.trip.legs.'),
});

export function createTripLinks(db: Database, flight: (id: string) => Flight | undefined) {
  db.run('CREATE TABLE IF NOT EXISTS trip_links (trip TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE)');
  // Keep the high-water mark even after revocation or restore. Old URLs must never open another trip.
  db.run('CREATE TABLE IF NOT EXISTS trip_link_counts (route TEXT PRIMARY KEY, issued INTEGER NOT NULL)');
  const reserve = db.query<{ issued: number }, [string]>(`
    INSERT INTO trip_link_counts (route, issued) VALUES (?, 1)
    ON CONFLICT(route) DO UPDATE SET issued = issued + 1
    RETURNING issued
  `);
  const key = "COALESCE(json_extract(body, '$.tripId'), id)";
  db.run(`CREATE INDEX IF NOT EXISTS flights_by_trip ON flights(${key}) WHERE body IS NOT NULL`);
  const members = db.query<{ body: string }, [string]>(
    `SELECT body FROM flights WHERE body IS NOT NULL AND ${key} = ?`,
  );
  const byToken = db.query<{ trip: string }, [string]>('SELECT trip FROM trip_links WHERE token = ?');
  const byTrip = db.query<{ token: string }, [string]>('SELECT token FROM trip_links WHERE trip = ?');
  const issue = db.query(`
    INSERT INTO trip_links (trip, token) VALUES (?, ?)
    ON CONFLICT(trip) DO UPDATE SET token = excluded.token
  `);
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

  function token(trip: string) {
    const slug = byTrip.get(trip)?.token;
    return slug && tripSlugPattern.test(slug) ? slug : undefined;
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
    // Only an explicit create replaces a legacy link with a new share URL.
    let slug = token(trip);
    if (action === 'create' && !slug) {
      const route = tripRoute(legs.sort((a, b) => start(a) - start(b)));
      const { issued } = reserve.get(route)!;
      const suffix = randomBytes(6).toString('base64url');
      slug = `${route}${issued === 1 ? '' : `-${issued}`}-${suffix}`;
      issue.run(trip, slug);
    }
    return { url: slug ? `${origin}${paths.trip}/${slug}` : null };
  });

  return {
    manage: manage.immediate,
    token,
    read: db.transaction((token: string) => {
      if (!tripSlugPattern.test(token)) return;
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
