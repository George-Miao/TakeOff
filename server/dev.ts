import { Database } from 'bun:sqlite';
import { repository } from '../package.json';
import { localParts } from '../shared/airports';
import type { Overview } from '../shared/http';
import { defaults, settingsSchema, type Flight } from '../shared/model';
import { searchSchema } from './actions';
import { tripPushResponse } from './app';
import { createPush } from './monitor/push';
import { profile, publicIdentity, publicTrip } from './profile';
import { createStore } from './store';
import { tripLinkRequest } from './trip-links';

function sampleFlights(): Flight[] {
  const now = Math.floor(Date.now() / 60_000) * 60_000;
  const instant = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
  const tripId = crypto.randomUUID();
  function leg(number: string, airline: string, from: string, to: string, start: number, duration: number): Flight {
    const departure = instant(start);
    const arrival = instant(start + duration);
    return {
      id: crypto.randomUUID(), number, airline, from, to, departure, arrival,
      date: localParts(departure, from).date, source: 'manual',
      ...(start < 0
        ? { outcome: 'flown', actualDeparture: departure, actualArrival: instant(start + duration + 12) }
        : { outcome: 'planned' }),
    };
  }
  const day = 1440;
  return [
    { ...leg('BA178', 'British Airways', 'JFK', 'LHR', 120, 420), tripId, aircraft: 'Boeing 777-300ER',
      seat: '17A', cabin: 'Premium economy', departureTerminal: '8', departureGate: '14', arrivalTerminal: '5', arrivalGate: 'B32' },
    { ...leg('BA326', 'British Airways', 'LHR', 'CDG', 635, 70), tripId, seat: '8C', departureTerminal: '5', arrivalTerminal: '2B' },
    leg('AF274', 'Air France', 'CDG', 'HND', 8 * day, 840),
    leg('JL913', 'Japan Airlines', 'HND', 'OKA', 15 * day, 160),
    leg('NH110', 'ANA', 'HND', 'JFK', 22 * day, 770),
    leg('DL415', 'Delta Air Lines', 'LAX', 'JFK', -5 * day, 335),
    leg('QF11', 'Qantas', 'SYD', 'LAX', -10 * day, 830),
    leg('SQ231', 'Singapore Airlines', 'SIN', 'SYD', -18 * day, 465),
    leg('SQ317', 'Singapore Airlines', 'LHR', 'SIN', -23 * day, 780),
    leg('BA178', 'British Airways', 'JFK', 'LHR', -400 * day, 420),
  ];
}

export function createMockApp() {
  const db = new Database(':memory:', { strict: true });
  const store = createStore(db);
  // Web Push requires an HTTPS contact even when the demo runs on loopback.
  const push = createPush(db, repository.url);
  const samples = sampleFlights();
  store.replace(samples);
  const overview: Overview = {
    name: 'Demo', settings: { ...defaults, showTrips: true, showStats: true }, reports: {}, tracks: {},
    health: { publicKey: '', alerts: false },
    usage: { provider: 'FlightAware', enabled: true, used: 0, limit: 1000 },
  };

  async function handle(req: Request) {
    const { origin, pathname } = new URL(req.url);
    switch (`${req.method} ${pathname}`) {
      case 'GET /api/overview':
        return Response.json(overview);
      case 'GET /api/profile': {
        const view = profile(overview.name, overview.settings, store.flights(), overview.reports);
        if (view) return Response.json(view);
        return Response.json({ error: 'This page is not shared.' }, { status: 404 });
      }
      case 'POST /api/trip-link': {
        const link = store.links.manage(origin, tripLinkRequest.parse(await req.json()));
        return link ? Response.json(link) : Response.json({ error: 'Sync this trip and make sure it isn’t hidden.' }, { status: 409 });
      }
      case 'POST /api/trip': {
        const { token } = await req.json();
        const legs = store.links.read(token);
        if (!legs) return Response.json({ error: 'This trip is not shared.' }, { status: 404 });
        return Response.json({
          ...publicIdentity(overview.name, overview.settings),
          trips: [publicTrip(legs, overview.reports, 'link')],
          publicKey: legs.some((leg) => leg.outcome === 'planned') ? push.publicKey : undefined,
        });
      }
      case 'POST /api/trip/push':
        return tripPushResponse(await req.json(), store, push.tripPush);
      case 'POST /api/sync':
        return Response.json(store.sync(await req.json()));
      case 'POST /api/settings':
        overview.settings = settingsSchema.parse({ ...overview.settings, ...await req.json() });
        return Response.json(overview.settings);
      case 'POST /api/refresh': {
        const { id } = await req.json();
        const flight = store.flight(id);
        if (!flight) return Response.json({ error: 'Sync this flight before refreshing.' }, { status: 404 });
        const now = Date.now();
        const at = new Date(now).toISOString();
        const previous = overview.reports[id]?.[0];
        overview.reports[id] = [{
          source: overview.usage.provider, status: 'scheduled', at, fetched: at,
          validUntil: new Date(now + 3_600_000).toISOString(),
          gate: flight.departureGate, terminal: flight.departureTerminal,
        }];
        overview.usage.used++;
        if (flight.outcome === 'planned' && flight.departureGate && previous?.gate !== flight.departureGate) {
          const token = store.links.token(flight.tripId ?? flight.id);
          if (token) push.notifyTrip(token);
        }
        return Response.json({ ok: true });
      }
      case 'POST /api/search': {
        const query = searchSchema.parse(await req.json());
        const matches = samples.filter((flight) => flight.date === query.date && ('number' in query
          ? flight.number === query.number.replaceAll(' ', '').toUpperCase()
          : flight.from === query.from && flight.to === query.to));
        return Response.json(matches.map((flight) => ({ flight })));
      }
      default:
        return Response.json({ error: 'Unavailable in the mock preview.' }, { status: 404 });
    }
  }
  return { handle };
}
