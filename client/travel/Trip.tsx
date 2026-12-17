import { useState } from 'react';
import { BellOff, EyeOff, Link2 } from 'lucide-react';
import { journeys, start } from '@shared/journeys';
import type { Flight } from '@shared/model';
import { Dialog } from '@/components/Dialog';
import { Dropdown, type DropdownGroup } from '@/components/Dropdown';
import { compactDuration, dateLabel, minutes } from '@/travel/timing';

export type TripChoice = { action: string; hidden?: boolean; muted?: boolean };

function summary(legs: Flight[]) {
  const first = legs[0];
  const last = legs[legs.length - 1];
  const name = legs.length === 1 ? first.number : `${legs.length} legs`;
  return `${first.from} to ${last.divertedTo ?? last.to} · ${dateLabel(first.date)}${name ? ` · ${name}` : ''}`;
}

// A connection is an invitation, never an implicit change to the public itinerary.
export function tripPlan(flight: Flight, flights: Flight[]) {
  const groups = journeys(flights);
  const current = groups.find((group) => group.some((f) => f.id === flight.id));
  const mine = current?.map((f) => (f.id === flight.id ? flight : f)) ?? [flight];
  const others = groups.filter((group) => group !== current);
  const suggestions = new Map<string, string>();
  const plan = { id: flight.id, mine, others, suggestions };
  if (!flight.date || !/^[A-Z0-9]{3,4}$/.test(flight.from) || !/^[A-Z0-9]{3,4}$/.test(flight.to)) return plan;
  mine.sort((a, b) => start(a) - start(b));
  const available = (leg: Flight) => leg.outcome !== 'skipped' && leg.outcome !== 'canceled';
  const active = mine.filter(available);
  if (!active.length) return plan;
  const first = active[0];
  const last = active[active.length - 1];
  const firstTime = start(first);
  const lastTime = start(last);
  let before: Flight | undefined;
  let after: Flight | undefined;
  let beforeId = '';
  let afterId = '';
  let beforeTime = -Infinity;
  let afterTime = Infinity;
  for (const group of others) {
    for (const leg of group) {
      if (!available(leg)) continue;
      const when = start(leg);
      if (when < firstTime && when > beforeTime) {
        before = leg;
        beforeId = group[0].id;
        beforeTime = when;
      }
      if (when > lastTime && when < afterTime) {
        after = leg;
        afterId = group[0].id;
        afterTime = when;
      }
    }
  }
  function suggest(id: string, incoming: Flight, outbound: Flight) {
    const arrival = incoming.arrival ?? incoming.actualArrival;
    const departure = outbound.departure ?? outbound.actualDeparture;
    if ((incoming.divertedTo ?? incoming.to) !== outbound.from || !arrival || !departure) return;
    const ms = Date.parse(departure) - Date.parse(arrival);
    if (ms >= 0 && ms <= 86_400_000)
      suggestions.set(id, `${compactDuration(minutes(arrival, departure))} at ${outbound.from}`);
  }
  if (before) suggest(beforeId, before, first);
  if (after) suggest(afterId, last, after);
  return plan;
}

interface Plan {
  id: string;
  mine: Flight[];
  others: Flight[][];
  suggestions: Map<string, string>;
}

function selectedTrip(plan: Plan, choice: TripChoice) {
  const { mine, others, id } = plan;
  const { action } = choice;
  let legs = mine;
  let separate: Flight[] = [];
  if (action === 'detach') {
    legs = mine.filter((f) => f.id === id);
    separate = mine.filter((f) => f.id !== id);
  } else if (action.startsWith('split:')) {
    const index = mine.findIndex((f) => f.id === action.slice(6));
    if (index <= 0) return;
    const earlier = mine.slice(0, index);
    const later = mine.slice(index);
    [legs, separate] = earlier.some((f) => f.id === id) ? [earlier, later] : [later, earlier];
  } else if (action) {
    const target = others.find((group) => group[0].id === action);
    if (!target) return;
    legs = [...mine, ...target];
  }
  const privateOnly = legs.some((f) => f.source === 'flightaware');
  const hidden = privateOnly || (choice.hidden ?? legs.some((f) => f.hidden));
  const muted = choice.muted ?? legs.some((f) => f.muted);
  return { legs, separate, hidden, muted, privateOnly };
}

export function tripUpdates(flight: Flight, plan: Plan, choice: TripChoice): Flight[] {
  const result = selectedTrip(plan, choice);
  if (!result) throw new Error('That trip changed. Choose how to group your flights again.');
  const { legs, separate, hidden, muted } = result;
  const tripId =
    legs.length === 1
      ? undefined
      : separate.length
        ? crypto.randomUUID()
        : (legs.find((f) => f.tripId)?.tripId ?? crypto.randomUUID());
  const changed: Flight[] = [];
  for (const leg of legs) {
    const here = leg.id === flight.id;
    if (here || leg.tripId !== tripId || !!leg.hidden !== hidden || !!leg.muted !== muted) {
      changed.push({
        ...(here ? flight : leg),
        tripId,
        hidden: hidden === !!leg.hidden ? leg.hidden : hidden,
        muted: muted === !!leg.muted ? leg.muted : muted,
      });
    }
  }
  if (separate.length === 1) changed.push({ ...separate[0], tripId: undefined });
  return changed;
}

function tripOptions({ mine, others }: Plan, unavailable?: string) {
  const current: DropdownGroup = {
    items: [{ value: '', label: mine.length > 1 ? `Keep current trip (${mine.length} legs)` : 'Keep as a separate trip' }],
  };
  if (unavailable) current.items.push({ value: unavailable, label: 'Trip unavailable', disabled: true });
  const groups = [current];
  if (mine.length > 1) {
    const items = mine.slice(1).map((leg) => ({
      value: `split:${leg.id}`,
      label: `Split before ${leg.from} to ${leg.to}${leg.date ? ` · ${dateLabel(leg.date)}` : ''} ${leg.number}`.trimEnd(),
    }));
    if (mine.length > 2) items.unshift({ value: 'detach', label: 'Separate this flight only' });
    groups.push({ label: 'Split this trip', items });
  }
  if (others.length) {
    groups.push({
      label: 'Merge with a trip',
      items: others.map((target) => ({ value: target[0].id, label: summary(target) })),
    });
  }
  return groups;
}

export function TripEditor({
  plan,
  initial,
  save,
  close,
}: {
  plan: Plan;
  initial?: TripChoice;
  save: (choice: TripChoice) => void | Promise<void>;
  close: () => void;
}) {
  // A sync while editing must not silently change the legs affected by the save.
  const [snapshot] = useState(() => ({ plan, save }));
  const [choice, setChoice] = useState<TripChoice>(initial ?? { action: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    setBusy(true);
    setError('');
    try {
      await snapshot.save(choice);
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save this trip.');
      setBusy(false);
    }
  }
  return (
    <Dialog title={initial ? 'Trip settings' : 'Edit trip'} close={close}>
      <div className="tf-entry">
        <fieldset className="tf-form-reset" disabled={busy}>
          <TripFields plan={snapshot.plan} choice={choice} change={setChoice} />
          {error && <div className="error" role="alert">{error}</div>}
          <div className="tf-actions tf-submit">
            <button type="button" className="btn primary tf-action-main" onClick={submit}>
              {busy ? 'Saving…' : initial ? 'Apply' : 'Save trip'}
            </button>
          </div>
        </fieldset>
      </div>
    </Dialog>
  );
}

function TripFields({
  plan,
  choice,
  change,
}: {
  plan: Plan;
  choice: TripChoice;
  change: (choice: TripChoice) => void;
}) {
  const { mine, others, suggestions } = plan;
  const selected = selectedTrip(plan, choice);
  function group(action: string) {
    // A merge must not unhide or unmute an existing trip without a new, explicit choice.
    change({ action, hidden: choice.hidden || undefined, muted: choice.muted || undefined });
  }
  return (
    <>
      {!choice.action &&
        [...suggestions].map(([id, connection]) => {
          const target = others.find((g) => g[0].id === id)!;
          return (
            <div key={id} className="tf-suggestion">
              <Link2 size={18} aria-hidden="true" />
              <div>
                <strong>Connection · {connection}</strong>
                <small>{summary(target)}</small>
              </div>
              <button className="btn" type="button" onClick={() => group(id)}>
                Join trip
              </button>
            </div>
          );
        })}
      {(!selected || others.length > 0 || mine.length > 1) && (
        <div className="field">
          <Dropdown
            label="Group flights"
            showLabel
            items={tripOptions(plan, selected ? undefined : choice.action)}
            value={choice.action}
            onChange={group}
          />
        </div>
      )}
      {selected && (
        <>
          {selected.legs.length > 1 && (
            <small className="muted">
              These settings apply to all {selected.legs.length} flights in this trip.
            </small>
          )}
          <label className="tf-check">
            <EyeOff size={19} aria-hidden="true" />
            <span>
              Hide trip
              <small>
                {selected.privateOnly
                  ? 'Trips with FlightAware flights stay private.'
                  : 'Exclude this trip from the public itinerary and public statistics.'}
              </small>
            </span>
            <input
              type="checkbox"
              checked={selected.hidden}
              disabled={selected.privateOnly}
              onChange={(e) => change({ ...choice, hidden: e.currentTarget.checked })}
            />
          </label>
          <label className="tf-check">
            <BellOff size={19} aria-hidden="true" />
            <span>
              Mute trip
              <small>Turn off push alerts for this trip only.</small>
            </span>
            <input
              type="checkbox"
              checked={selected.muted}
              onChange={(e) => change({ ...choice, muted: e.currentTarget.checked })}
            />
          </label>
        </>
      )}
    </>
  );
}
