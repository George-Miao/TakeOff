import { v4 as uuid } from 'uuid';
import type { Flight } from './model';

export type TripChoice = { action: string; hidden?: boolean; muted?: boolean };

export interface TripPlan {
  id: string;
  mine: Flight[];
  others: Flight[][];
}

export function selectedTrip({ mine, others, id }: TripPlan, choice: TripChoice) {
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
  // A single hidden leg hides the entire trip, even if synced flags differ.
  // Splitting it must not silently reveal either half.
  const hidden = choice.hidden ?? (legs.some((f) => f.hidden) || separate.some((f) => f.hidden));
  const muted = choice.muted ?? (legs.some((f) => f.muted) || separate.some((f) => f.muted));
  return { legs, separate, hidden, muted };
}

export function tripUpdates(flight: Flight, plan: TripPlan, choice: TripChoice): Flight[] {
  const result = selectedTrip(plan, choice);
  if (!result) throw new Error('That trip changed. Choose how to group your flights again.');
  const { legs, separate, hidden, muted } = result;
  const changed: Flight[] = [];
  function apply(group: Flight[], tripId: string | undefined, hide: boolean, mute: boolean) {
    for (const leg of group) {
      const here = leg.id === flight.id;
      if (here || leg.tripId !== tripId || !!leg.hidden !== hide || !!leg.muted !== mute) {
        changed.push({
          ...(here ? flight : leg),
          tripId,
          hidden: hide === !!leg.hidden ? leg.hidden : hide,
          muted: mute === !!leg.muted ? leg.muted : mute,
        });
      }
    }
  }
  const tripId =
    legs.length === 1
      ? undefined
      : separate.length
        ? uuid()
        : (legs.find((f) => f.tripId)?.tripId ?? uuid());
  apply(legs, tripId, hidden, muted);
  if (separate.length) {
    // A trip can be keyed by the very flight now leaving it.
    const key = separate[0].tripId ?? separate[0].id;
    const otherId = separate.length === 1 ? undefined : key === (tripId ?? flight.id) ? uuid() : key;
    apply(separate, otherId, plan.mine.some((f) => f.hidden), plan.mine.some((f) => f.muted));
  }
  return changed;
}
