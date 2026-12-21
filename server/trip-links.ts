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

const key = "COALESCE(json_extract(body, '$.tripId'), id)";

export function initLinks(db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS trip_links (
      account TEXT NOT NULL, trip TEXT NOT NULL, token TEXT NOT NULL UNIQUE, PRIMARY KEY (account, trip)
    );
    CREATE TABLE IF NOT EXISTS trip_link_counts (
      account TEXT NOT NULL, route TEXT NOT NULL, issued INTEGER NOT NULL, PRIMARY KEY (account, route)
    );
    CREATE INDEX IF NOT EXISTS flights_by_trip ON flights(account, ${key}) WHERE body IS NOT NULL;
  `);
}

export function createTripLinks(db: Database, account: string, flight: (id: string) => Flight | undefined) {
  // Keep the high-water mark even after revocation or restore.
  const reserve = db.query<{ issued: number }, [string, string]>(`
    INSERT INTO trip_link_counts VALUES (?, ?, 1)
    ON CONFLICT(account, route) DO UPDATE SET issued = issued + 1
    RETURNING issued
  `);
  const members = db.query<{ body: string }, [string, string]>(
    `SELECT body FROM flights WHERE account=? AND body IS NOT NULL AND ${key}=?`,
  );
  const byToken = db.query<{ trip: string }, [string, string]>('SELECT trip FROM trip_links WHERE account=? AND token=?');
  const byTrip = db.query<{ token: string }, [string, string]>('SELECT token FROM trip_links WHERE account=? AND trip=?');
  const issue = db.query(`
    INSERT INTO trip_links VALUES (?, ?, ?)
    ON CONFLICT(account, trip) DO UPDATE SET token = excluded.token
  `);
  const revoke = db.query('DELETE FROM trip_links WHERE account=? AND trip=?');

  function visible(trip: string) {
    const legs: Flight[] = [];
    for (const { body } of members.iterate(account, trip)) {
      const leg: Flight = JSON.parse(body);
      if (leg.hidden) return;
      legs.push(leg);
    }
    return legs.length ? legs : undefined;
  }

  function token(trip: string) {
    const slug = byTrip.get(account, trip)?.token;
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
      revoke.run(account, trip);
      return { url: null };
    }
    // Only an explicit create replaces a legacy link with a new share URL.
    let slug = token(trip);
    if (action === 'create' && !slug) {
      const route = tripRoute(legs.sort((a, b) => start(a) - start(b)));
      const { issued } = reserve.get(account, route)!;
      const suffix = randomBytes(6).toString('base64url');
      slug = `${route}${issued === 1 ? '' : `-${issued}`}-${suffix}`;
      issue.run(account, trip, slug);
    }
    return { url: slug ? `${origin}${paths.trip}/${slug}` : null };
  });

  return {
    manage: manage.immediate,
    token,
    read: db.transaction((token: string) => {
      if (!tripSlugPattern.test(token)) return;
      const link = byToken.get(account, token);
      return link && visible(link.trip)?.sort((a, b) => start(a) - start(b));
    }),
    // Invalidate both sides inside the flight write transaction, even on a merge into an existing key.
    changing(before?: Flight, after?: Flight) {
      const from = before && (before.tripId ?? before.id);
      const to = after && (after.tripId ?? after.id);
      if (from && from !== to) revoke.run(account, from);
      if (to && (from !== to || after?.hidden)) revoke.run(account, to);
    },
    clear() { db.run('DELETE FROM trip_links WHERE account=?', [account]); },
  };
}
