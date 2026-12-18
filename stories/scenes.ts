import { expect, userEvent, waitFor, within } from 'storybook/test';
import type { Scenario } from './store';

export const phone = { viewport: { value: 'phone', isRotated: false } };
export const narrow = { viewport: { value: 'narrow', isRotated: false } };
export const tablet = { viewport: { value: 'tablet', isRotated: false } };

export function scene(session: Scenario, path?: string) {
  return { parameters: { session, ...(path && { path }) } };
}

// Route transitions and Base UI portals mount at zero opacity.
export async function visible(element: HTMLElement) {
  await waitFor(() => expect(element).toBeVisible());
}

export async function openDropdown(canvas: HTMLElement, name: string) {
  await userEvent.click(await within(canvas).findByRole('combobox', { name }));
  return within(await within(canvas.ownerDocument.body).findByRole('listbox', { name }));
}

export async function select(canvas: HTMLElement, name: string, option: string) {
  const list = await openDropdown(canvas, name);
  await userEvent.click(await list.findByRole('option', { name: option }));
}
