import { expect, test } from 'bun:test';
import { tripPlan } from '@/travel/Trip';
import { flightOverview, needsReview } from '@/travel/review';
import { isUpcoming } from '../shared/journeys';
import type { Flight, Report } from '../shared/model';
import { tripUpdates } from '../shared/trips';

const inbound: Flight = {
  id: crypto.randomUUID(),
  source: 'manual',
  number: 'AB123',
  date: '2026-04-01',
  from: 'NRT',
  to: 'LAX',
  outcome: 'planned',
  departure: '2026-04-01T09:00:00Z',
  arrival: '2026-04-01T19:30:00Z',
  hidden: true,
  muted: true,
};
const outbound: Flight = {
  id: crypto.randomUUID(),
  source: 'manual',
  number: 'AB124',
  date: '2026-04-02',
  from: 'LAX',
  to: 'SFO',
  outcome: 'planned',
  departure: '2026-04-02T19:30:00Z',
  arrival: '2026-04-02T21:00:00Z',
};

test('suggest adjacent connections across local days up to exactly 24 hours, without auto-joining', () => {
  const plan = tripPlan(outbound, [inbound]);
  expect(plan.suggestions.has(inbound.id)).toBe(true);
  expect(tripUpdates(outbound, plan, { action: '' })[0].tripId).toBeUndefined();
  expect(tripPlan({ ...outbound, departure: '2026-04-02T19:31:00Z' }, [inbound]).suggestions.size).toBe(0);
  expect(tripPlan({ ...outbound, from: 'BUR' }, [inbound]).suggestions.size).toBe(0);
  expect(tripPlan(outbound, [{ ...inbound, outcome: 'canceled' }]).suggestions.size).toBe(0);
  expect(tripPlan(outbound, [{ ...inbound, arrival: undefined }]).suggestions.size).toBe(0);
});

test('joining a hidden muted trip propagates both controls; split keeps other legs private', () => {
  const joined = tripUpdates(outbound, tripPlan(outbound, [inbound]), { action: inbound.id });
  expect(joined.every((f) => f.hidden && f.muted && f.tripId && f.tripId === joined[0].tripId)).toBe(true);
  const selected = joined.find((f) => f.id === outbound.id)!;
  const split = tripUpdates(selected, tripPlan(selected, joined), {
    action: `split:${selected.id}`,
    hidden: false,
    muted: false,
  });
  expect(split.find((f) => f.id === inbound.id)).toMatchObject({ hidden: true, muted: true });
  expect(split.find((f) => f.id === outbound.id)).toMatchObject({ hidden: false, muted: false });
  expect(split.every((f) => !f.tripId)).toBe(true);
});

test('a FlightAware trip can be shared, hidden on merge, and made visible again', () => {
  const flight: Flight = { ...outbound, source: 'flightaware' };
  const [saved] = tripUpdates(flight, tripPlan(flight, []), { action: '' });
  expect(saved.hidden).toBeFalsy();

  const joined = tripUpdates(saved, tripPlan(saved, [inbound]), { action: inbound.id });
  expect(joined.map((f) => f.hidden)).toEqual([true, true]);
  const visible = tripUpdates(joined[0], tripPlan(joined[0], joined), { action: '', hidden: false });
  expect(visible.map((f) => f.hidden)).toEqual([false, false]);
});

test('date-only flights need review after the departure airport rolls over, not at UTC midnight', () => {
  const flight = { ...inbound, arrival: undefined };
  expect(needsReview(flight, undefined, Date.parse('2026-04-01T14:59:59Z'))).toBe(false);
  expect(needsReview(flight, undefined, Date.parse('2026-04-01T15:00:00Z'))).toBe(true);
});

test('an airborne update keeps an overdue flight out of review until the feed goes quiet', () => {
  const at = '2026-04-01T19:31:00Z';
  const now = Date.parse(at);
  expect(needsReview(inbound, undefined, now)).toBe(true);
  expect(
    needsReview(inbound, { source: 'Avinor', status: 'airborne', at, fetched: at, validUntil: '2026-04-01T19:35:00Z' }, now),
  ).toBe(false);
});

test('the upcoming globe drops a departed leg but keeps its future connection', () => {
  const legs = [inbound, outbound].map((leg) => ({ ...leg, tripId: inbound.id }));
  const departure = Date.parse(inbound.departure!);
  expect(flightOverview(legs, {}, departure - 1).routes).toMatchObject([
    { from: 'NRT', to: 'LAX' },
    { from: 'LAX', to: 'SFO' },
  ]);
  const { active, routes } = flightOverview(legs, {}, departure);
  expect(active.has(inbound.id)).toBe(true);
  expect(routes).toMatchObject([{ from: 'LAX', to: 'SFO' }]);
  expect(flightOverview(legs, {}, Date.parse(outbound.arrival!)).routes).toEqual([]);
});

test('a revised departure keeps a delayed route visible, but actual events and cancellations override it', () => {
  const at = '2026-04-01T09:30:00Z';
  const now = Date.parse(at);
  const report: Report = {
    source: 'FlightAware',
    at,
    fetched: at,
    validUntil: '2026-04-01T10:00:00Z',
    departure: '2026-04-01T09:50:00Z',
  };
  const routes = (leg: Flight, update: Partial<Report>) =>
    flightOverview([leg], { [leg.id]: [{ ...report, ...update }] }, now).routes;
  expect(routes(inbound, { status: 'delayed' })).toMatchObject([{ from: 'NRT', to: 'LAX' }]);
  for (const status of ['departed', 'airborne', 'landed', 'arrived', 'canceled', 'uncertain', 'diverted'] as const)
    expect(routes(inbound, { status })).toEqual([]);
  expect(routes(inbound, { actualDeparture: at })).toEqual([]);
  expect(routes({ ...inbound, takeoff: at }, {})).toEqual([]);
});

test('the globe uses the departure airport day for date-only plans and excludes non-travel records', () => {
  const leg = { ...inbound, departure: undefined, arrival: undefined };
  const others = (['flown', 'review', 'canceled', 'skipped'] as const).map((outcome) => ({
    ...outbound, id: outcome, outcome,
  }));
  const midnight = Date.parse('2026-03-31T15:00:00Z');
  expect(flightOverview([leg, ...others], {}, midnight - 1).routes).toMatchObject([{ from: 'NRT', to: 'LAX' }]);
  expect(flightOverview([leg, ...others], {}, midnight).routes).toEqual([]);
});

test('missing arrival eventually leaves the active slot but never counts as flown', () => {
  const next = (at: string) => [inbound, outbound].find((leg) => isUpcoming(leg, Date.parse(at)));
  expect(next('2026-04-01T19:35Z')).toBe(inbound);
  expect(next('2026-04-02T10:00Z')).toBe(outbound);
  expect(inbound.outcome).toBe('planned');
});
