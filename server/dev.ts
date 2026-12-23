import { Database } from 'bun:sqlite';
import { repository } from '../package.json';
import { localParts } from '../shared/airports';
import { sampleHistory } from '../shared/sample-flights';
import { monthlyUnits, statusUnits } from '../shared/status-checks';
import type { Overview, SourceChange } from '../shared/http';
import { defaults, settingsSchema, type Flight } from '../shared/model';
import { searchSchema } from './actions';
import { tripPushResponse } from './app';
import { createPush, tripPushRequest } from './monitor/push';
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
  const lastTrip = -28 * day;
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
    leg('BA178', 'British Airways', 'JFK', 'LHR', lastTrip, 420),
    ...sampleHistory(new Date(now + lastTrip * 60_000), () => crypto.randomUUID()),
  ];
}

export function createMockApp() {
  const db = new Database(':memory:', { strict: true });
  const account = 'demo';
  const store = createStore(db, account);
  // Web Push requires an HTTPS contact even when the demo runs on loopback.
  const push = createPush(db, account, repository.url);
  const samples = sampleFlights();
  store.replace(samples);
  const overview: Overview = {
    account, legacy: false, name: 'Demo', settings: { ...defaults, handle: 'demo', showTrips: true, showStats: true },
    reports: {}, tracks: {},
    sources: {
      writable: true,
      providers: {
        FlightAware: { limit: monthlyUnits.FlightAware, used: 0, affected: 0 },
        AeroDataBox: { limit: monthlyUnits.AeroDataBox, used: 0, affected: 0 },
      },
    },
    health: { publicKey: '', alerts: false },
    usage: { provider: 'FlightAware', enabled: true, used: 0, limit: monthlyUnits.FlightAware },
  };

  async function handle(req: Request) {
    const { origin, pathname } = new URL(req.url);
    switch (`${req.method} ${pathname}`) {
      case 'GET /api/session':
        return Response.json({ account });
      case 'GET /api/overview':
        return Response.json(overview);
      case `GET /api/profile/${overview.settings.handle}`: {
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
        return tripPushResponse(tripPushRequest.parse(await req.json()), store, push.tripPush);
      case 'POST /api/sync':
        return Response.json(store.sync(await req.json()));
      case 'POST /api/settings':
        overview.settings = settingsSchema.parse({ ...overview.settings, ...await req.json() });
        return Response.json(overview.settings);
      case 'POST /api/source': {
        // This preview has only manual samples. Never retain or send a supplied key.
        const { provider, limit, checkFrequency } = await req.json() as SourceChange;
        if (provider === 'None') {
          overview.usage = { provider, enabled: false, used: 0, limit: 0, china: false, chinaCalls: 0, japan: false };
        } else {
          if (checkFrequency) overview.settings = settingsSchema.parse({ ...overview.settings, checkFrequency });
          const meter = overview.sources.providers[provider];
          meter.limit = limit ?? meter.limit;
          const usage = { enabled: true, used: meter.used, limit: meter.limit };
          overview.usage = provider === 'FlightAware' ? { ...usage, provider } : { ...usage, provider, china: false, chinaCalls: 0, japan: false };
        }
        overview.reports = {};
        return Response.json({ matched: 0, missing: 0, ambiguous: 0, failed: 0 });
      }
      case 'POST /api/refresh': {
        if (overview.usage.provider === 'None') return Response.json({ error: 'Updates are off.' }, { status: 400 });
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
        overview.usage.used += statusUnits[overview.usage.provider];
        overview.sources.providers[overview.usage.provider].used = overview.usage.used;
        if (flight.outcome === 'planned' && flight.departureGate && previous?.gate !== flight.departureGate) {
          const token = store.links.token(flight.tripId ?? flight.id);
          if (token) push.notifyTrip(token);
        }
        return Response.json({ ok: true });
      }
      case 'POST /api/search': {
        if (overview.usage.provider === 'None') return Response.json({ error: 'Search is off.' }, { status: 400 });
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
