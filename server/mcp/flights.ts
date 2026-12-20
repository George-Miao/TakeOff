import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { matches, searchText, words } from '../../shared/entries';
import { isUpcoming, start } from '../../shared/journeys';
import { resolve } from '../../shared/live';
import { flightSchema, type Flight } from '../../shared/model';
import { statistics } from '../../shared/stats';
import type { Edit } from '../../shared/sync';
import { terminalFor } from '../../shared/terminals';
import { outOfOrder } from '../../shared/times';
import { tripUpdates, type TripChoice } from '../../shared/trips';
import { searchSchema } from '../actions';
import type { createMonitor } from '../monitor';
import { flightNumber } from '../../shared/flight-number';
import type { Store } from '../store';
import { result } from './result';

const read = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const write = { ...read, readOnlyHint: false, destructiveHint: true };
const lookup = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const missing = 'Flight not found. Use list_flights to find a saved flight.';
const fields = flightSchema.shape;
const id = fields.id.describe('Saved flight ID, not a trip ID.');
const byId = z.strictObject({ id });
const current = byId.extend({
  revision: z.string().describe('Copy the revision for this ID from get_flight. It covers the whole trip.'),
});
const filters = z.strictObject({
  query: z.string().trim().min(1).max(256).optional().describe('Search places, flight details, airlines or notes.'),
  missing: z.enum(['number', 'times', 'airports']).optional().describe('Find entries with missing numbers or times, or unknown airports.'),
  date: fields.date.optional().describe('Exact local departure date.'),
  since: fields.date.optional().describe('First local departure date, inclusive.'),
  until: fields.date.optional().describe('Last local departure date, inclusive.'),
  from: fields.from.optional(),
  to: fields.to.optional(),
  number: fields.number.trim().min(1).optional().describe('Ticketed or operating flight number.'),
  outcome: fields.outcome.optional(),
  upcoming: z.boolean().optional().describe('True for upcoming plans only, false to exclude them.'),
  limit: z.int().min(1).max(100).default(25),
  offset: z.int().nonnegative().default(0),
});
const add = flightSchema.omit({ tripId: true }).extend({
  id: fields.id.optional().describe('Only for a match from search_flights. Keep its original ID.'),
  source: z.enum(['manual', 'aerodatabox', 'flightaware']).default('manual'),
  number: fields.number.trim().toUpperCase().default(''),
  outcome: fields.outcome.default('planned'),
  date: fields.date.describe('Departure date at the origin airport.'),
  hidden: fields.hidden.describe('Exclude from public trips and statistics.'),
  muted: fields.muted.describe('Turn off trip notifications.'),
}).strict();
const changes = flightSchema.omit({
  id: true, source: true, sourceId: true, tripId: true, hidden: true, muted: true,
}).strict();
const clearable = changes.omit({ date: true, from: true, to: true, number: true, outcome: true }).keyof();
const update = current.extend({
  changes: changes.partial().optional().describe('Only the fields to set. Omitted fields stay unchanged.'),
  clear: z.array(clearable).max(clearable.options.length).optional().describe('Optional fields to remove.'),
});
const editTrip = current.extend({
  hidden: z.boolean().optional().describe('Hide from public trips and statistics. Set false only to unhide.'),
  muted: z.boolean().optional().describe('Mute push notifications. Set false only to unmute.'),
  mergeWith: current.optional().describe('A flight in another trip. Both entire trips will be joined.'),
  splitBefore: id.optional().describe('Start a separate trip at this leg of the current trip, not the first.'),
  detach: z.literal(true).optional().describe('Separate just the selected flight from the other legs.'),
});

function checkTimes(flight: Flight) {
  const invalid = outOfOrder(flight);
  if (invalid) throw new Error(`${invalid[2]} times are out of order. Check local dates and offsets.`);
}

function numberKey(number: string) {
  return flightNumber(number) ?? number.replace(/\s+/g, '').toUpperCase();
}

function summary(f: Flight) {
  return {
    id: f.id, number: f.number, operatingNumber: f.operatingNumber, outcome: f.outcome,
    date: f.date, from: f.from, to: f.to, divertedTo: f.divertedTo,
    departure: f.departure, arrival: f.arrival, tripId: f.tripId, hidden: f.hidden, muted: f.muted,
  };
}

interface Snapshot {
  flight: Flight;
  legs: Flight[];
  revision: string;
}

function snapshot(flights: Flight[], id: string, expected?: string): Snapshot {
  const flight = flights.find((f) => f.id === id);
  if (!flight) throw new Error(missing);
  const key = flight.tripId ?? id;
  const legs = flights.filter((f) => (f.tripId ?? f.id) === key).sort((a, b) => start(a) - start(b));
  // Bind the selection and every affected leg, but never transient provider observations.
  const revision = new Bun.CryptoHasher('sha256').update(id).update(JSON.stringify(legs)).digest('hex');
  if (expected !== undefined && expected !== revision)
    throw new Error('This flight or its trip changed. Read it again with get_flight before editing.');
  return { flight, legs, revision };
}

function tripEdits({ flight, legs }: Snapshot, choice: TripChoice | 'delete', target?: Flight[]): Edit[] {
  const plan = { id: flight.id, mine: legs, others: target ? [target] : [] };
  const updates = tripUpdates(flight, plan, choice === 'delete' ? { action: 'detach' } : choice);
  const bases = new Map(legs.map((leg) => [leg.id, leg]));
  if (target) for (const leg of target) bases.set(leg.id, leg);
  return updates.map((mine) => {
    const id = mine.id;
    const base = bases.get(id)!;
    return choice === 'delete' && id === flight.id ? { id, base } : { id, base, mine };
  });
}

export function registerFlights(
  server: McpServer,
  store: Store,
  monitor: Pick<ReturnType<typeof createMonitor>, 'reports' | 'search' | 'refresh' | 'confirmed'>,
): void {
  function details(id: string) {
    const { flight, legs, revision } = snapshot(store.flights(), id);
    const reports = monitor.reports()[id];
    const live = reports && resolve(reports);
    const active = flight.outcome === 'planned';
    return result({
      flight,
      revision,
      live: live ?? null,
      terminals: {
        departure: terminalFor(flight, 'departure', live, active),
        arrival: terminalFor(flight, 'arrival', live, active),
      },
      trip: { legs: legs.map(summary), hidden: legs.some((f) => f.hidden), muted: legs.some((f) => f.muted) },
    });
  }

  server.registerTool('list_flights', {
    title: 'List saved flights',
    description: 'Filter saved flights by local departure day, route, number or outcome. Newest first, or soonest first for upcoming plans. Pass nextOffset as offset for the next page.',
    inputSchema: filters,
    annotations: read,
  }, ({ query, missing, date, since, until, from, to, number, outcome, upcoming, offset, limit }) => {
    if (since && until && since > until) throw new Error('The start date must not be after the end date.');
    const now = Date.now();
    const key = number && numberKey(number);
    const terms = query && words(query).split(' ');
    const flights = store.flights().filter((f) => {
      if ((date && f.date !== date) || (since && f.date < since) || (until && f.date > until)) return false;
      if ((from && f.from !== from) || (to && f.to !== to) || (outcome && f.outcome !== outcome)) return false;
      if (key && numberKey(f.number) !== key && (!f.operatingNumber || numberKey(f.operatingNumber) !== key)) return false;
      if (upcoming !== undefined && isUpcoming(f, now) !== upcoming) return false;
      if (missing && !matches(f, missing)) return false;
      if (!terms) return true;
      const text = searchText(f);
      return terms.every((term) => text.includes(term));
    });
    flights.sort((a, b) => {
      if (upcoming) return start(a) - start(b) || a.id.localeCompare(b.id);
      return b.date.localeCompare(a.date) || start(b) - start(a) || b.id.localeCompare(a.id);
    });
    return result({
      flights: flights.slice(offset, offset + limit).map(summary),
      total: flights.length,
      nextOffset: offset + limit < flights.length ? offset + limit : null,
    });
  });

  server.registerTool('get_flight', {
    title: 'Get saved flight',
    description: 'Read the saved flight, trip legs, revision and terminal sources. Live data is separate and null if unavailable. No provider request.',
    inputSchema: byId,
    annotations: read,
  }, ({ id }) => details(id));

  server.registerTool('logbook_stats', {
    title: 'Get logbook statistics',
    description: 'Count flown legs only, including hidden trips. Optionally limit to a local departure year.',
    inputSchema: z.strictObject({ year: z.int().min(0).max(9999).optional() }),
    annotations: read,
  }, ({ year }) => result(statistics(store.flights(), year)));

  server.registerTool('search_flights', {
    title: 'Search the flight provider',
    description: 'Uses provider quota. Search by local departure date and either number or both airports. To save a match, pass its flight object to add_flight, not its report.',
    inputSchema: z.strictObject({ query: searchSchema }),
    annotations: lookup,
  }, async ({ query }) => result({ matches: await monitor.search(query) }));

  server.registerTool('refresh_flight', {
    title: 'Refresh flight status',
    description: 'Check a saved planned flight. May spend provider quota, send alerts or update the outcome. Use get_flight first for cached status.',
    inputSchema: byId,
    annotations: { ...lookup, destructiveHint: true },
  }, async ({ id }) => {
    const flight = store.flight(id);
    if (!flight) throw new Error(missing);
    if (flight.outcome !== 'planned') throw new Error('Only planned flights can be refreshed.');
    await monitor.refresh(flight);
    return details(id);
  });

  server.registerTool('add_flight', {
    title: 'Add a flight',
    description: 'Save a manual flight (date, from, to) or a search match with its ID and source. Times need Z or a UTC offset. Set outcome to flown for flights taken. Use hidden for private trips before grouping with edit_trip.',
    inputSchema: z.strictObject({ flight: add }),
    annotations: { ...lookup, openWorldHint: false },
  }, ({ flight }) => {
    if (flight.source === 'manual') {
      if (flight.id || flight.sourceId !== undefined) throw new Error('Omit IDs for manual flights.');
    } else if (!flight.id) throw new Error('Keep the original ID from search_flights.');
    const id = flight.id ?? crypto.randomUUID();
    const mine = { ...flight, id };
    checkTimes(mine);
    monitor.confirmed(store.save([{ id, mine }]));
    return details(id);
  });

  server.registerTool('update_flight', {
    title: 'Update a saved flight',
    description: 'Read get_flight first. Set changes or clear optional fields by name. Changing an airport clears its previous gate and terminal. Times need Z or a UTC offset. Use edit_trip for grouping, hiding or muting.',
    inputSchema: update,
    annotations: write,
  }, ({ id, revision, changes, clear }) => {
    if (!clear?.length && (!changes || !Object.keys(changes).length))
      throw new Error('Specify changes or fields to clear.');
    const { flight: base } = snapshot(store.flights(), id, revision);
    const mine = { ...base };
    if (changes?.from && changes.from !== base.from) {
      delete mine.departureTerminal;
      delete mine.departureGate;
    }
    if (changes?.to && changes.to !== base.to) {
      delete mine.arrivalTerminal;
      delete mine.arrivalGate;
    }
    Object.assign(mine, changes);
    if (clear) {
      for (const key of clear) {
        if (changes && key in changes) throw new Error(`Cannot set and clear ${key} together.`);
        delete mine[key];
      }
    }
    checkTimes(mine);
    store.save([{ id, base, mine }]);
    return details(id);
  });

  server.registerTool('delete_flight', {
    title: 'Delete a flight',
    description: 'Permanently remove one saved flight, not its other trip legs. Use its current revision from get_flight.',
    inputSchema: current,
    annotations: write,
  }, ({ id, revision }) => {
    store.save(tripEdits(snapshot(store.flights(), id, revision), 'delete'));
    return result({ deleted: id });
  });

  server.registerTool('edit_trip', {
    title: 'Edit a trip',
    description: 'Use get_flight for each trip first. Choose at most one of mergeWith, splitBefore or detach. Settings apply to the resulting trip containing id. Hidden and muted carry over unless explicitly set false.',
    inputSchema: editTrip,
    annotations: write,
  }, ({ id, revision, mergeWith, splitBefore, detach, hidden, muted }) => {
    if ((mergeWith && (splitBefore || detach)) || (splitBefore && detach))
      throw new Error('Choose one grouping action.');
    if (!mergeWith && !splitBefore && !detach && hidden === undefined && muted === undefined)
      throw new Error('Choose a grouping action, hidden or muted.');
    const flights = store.flights();
    const selected = snapshot(flights, id, revision);
    if (detach && selected.legs.length === 1) throw new Error('This flight is already separate.');
    if (mergeWith && selected.legs.some((leg) => leg.id === mergeWith.id))
      throw new Error('These flights are already in the same trip.');
    const target = mergeWith && snapshot(flights, mergeWith.id, mergeWith.revision).legs;
    const action = target ? target[0].id : splitBefore ? `split:${splitBefore}` : detach ? 'detach' : '';
    store.save(tripEdits(selected, { action, hidden, muted }, target));
    return details(id);
  });
}
