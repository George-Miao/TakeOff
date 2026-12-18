import type { StoryContext } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import type { Flight } from '@shared/model';
import { flight, id, instant } from './fixtures';

export function portal(canvasElement: HTMLElement) {
  return within(canvasElement.ownerDocument.body);
}

export type Form = StoryContext['canvas'];

export async function dialog(canvasElement: HTMLElement, name: string | RegExp = /^(Add|Edit) flight$/) {
  const panel = await portal(canvasElement).findByRole('dialog', { name });
  await waitFor(() => expect(panel).toBeVisible());
  return within(panel);
}

export async function press(form: Form, name: string | RegExp) {
  const button = await form.findByRole('button', { name });
  button.scrollIntoView({ block: 'nearest' });
  await userEvent.click(button);
}

export async function expandTimes(form: Form) {
  const summary = form.getByText('Actual times and runway events');
  await userEvent.click(summary);
  summary.scrollIntoView({ block: 'start' });
}

export function applyEdits(flights: Flight[], changes: Flight[], remove: string[] = []) {
  const records = new Map(flights.map((leg) => [leg.id, leg]));
  for (const leg of changes) records.set(leg.id, leg);
  for (const id of remove) records.delete(id);
  return [...records.values()];
}

export const onward = flight({
  id: id(40), number: 'BA304', from: 'LHR', to: 'CDG', date: '2026-06-16',
  departure: instant(1140), arrival: instant(1220),
});

export const overnight = flight({
  id: id(41), number: 'BA112', departure: instant(630), arrival: instant(1060),
});

export const diverted = flight({
  id: id(42), date: '2026-06-14', outcome: 'flown', source: 'flighty',
  airline: 'British Airways', operatingNumber: 'BA178', number: 'AA6930',
  departure: '2026-06-14T14:00:00Z', arrival: '2026-06-14T21:00:00Z',
  actualDeparture: '2026-06-14T14:08:00Z', actualArrival: '2026-06-14T21:48:00Z',
  scheduledTakeoff: '2026-06-14T14:20:00Z', scheduledLanding: '2026-06-14T20:50:00Z',
  takeoff: '2026-06-14T14:27:00Z', landing: '2026-06-14T21:36:00Z',
  departureTerminal: '8', departureGate: '12B', arrivalTerminal: '5', arrivalGate: 'A10',
  aircraft: 'Boeing 777-300ER', registration: 'G-ZZZA', seat: '21A', cabin: 'Premium economy',
  divertedTo: 'CDG', notes: 'Diverted due to fog at Heathrow.\nContinued to London by train.',
});

export const unlisted = flight({
  id: id(43), number: '', from: 'Z9Z9', to: 'X9X9', outcome: 'flown', date: '1995-06-01',
  departure: '1995-06-01T09:10:00Z', arrival: '1995-06-01T10:45:00Z',
});
