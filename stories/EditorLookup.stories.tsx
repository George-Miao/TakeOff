import type { Meta, StoryObj } from '@storybook/react-vite';
import { http } from 'msw';
import { expect, fn } from 'storybook/test';
import { Lookup } from '@/travel/Lookup';
import { pending } from './store';
import { failure } from './network';
import { press } from './editor';
import { byNumber, byRoute, fillSearch, search, searchResults } from './editorSearch';

const meta = {
  title: 'Forms/Lookup',
  component: Lookup,
  parameters: {
    layout: 'padded',
    controls: { include: ['online', 'searchEnabled'] },
    ...searchResults('FlightAware'),
  },
  args: { online: true, searchEnabled: true, hidden: false, choose: fn() },
  render: (args) => <div style={{ maxWidth: 624, margin: '0 auto' }}><Lookup {...args} /></div>,
} satisfies Meta<typeof Lookup>;
export default meta;
type Story = StoryObj<typeof meta>;

function searchFailure(status: number, error: string) {
  return { msw: { handlers: [http.post('*/api/search', () => failure(error, status))] } };
}

export const FlightNumber: Story = {};
export const DirectRoute: Story = { play: ({ canvas }) => press(canvas, 'Route') };
export const NoServerKey: Story = { args: { searchEnabled: false } };
export const Offline: Story = { args: { online: false } };
export const OfflineRoute: Story = {
  args: { online: false },
  play: ({ canvas }) => fillSearch(canvas, byRoute),
};

export const SwappedAirports: Story = {
  play: async ({ canvas }) => {
    await fillSearch(canvas, byRoute);
    await press(canvas, 'Swap airports');
  },
};
export const InvalidNumber: Story = {
  play: async ({ canvas }) => {
    await search(canvas, { ...byNumber, number: 'BA' });
    await expect(canvas.getByRole('textbox')).toBeInvalid();
  },
};
export const SameAirport: Story = {
  play: async ({ canvas }) => {
    await search(canvas, { ...byRoute, to: byRoute.from });
    await canvas.findByRole('alert');
  },
};
export const Searching: Story = {
  parameters: { msw: { handlers: [http.post('*/api/search', pending)] } },
  play: async ({ canvas }) => {
    await search(canvas, byNumber);
    await canvas.findByRole('button', { name: /Searching/ });
  },
};
export const NumberResult: Story = {
  play: async ({ canvas }) => {
    await search(canvas, byNumber);
    await canvas.findByRole('button', { name: /BA178/ });
  },
};
export const RouteResults: Story = {
  parameters: searchResults('AeroDataBox'),
  play: async ({ canvas }) => {
    await search(canvas, byRoute);
    await canvas.findByRole('heading', { name: 'Choose your flight' });
  },
};
export const NoMatches: Story = {
  play: async ({ canvas }) => {
    await search(canvas, { ...byNumber, number: 'BA9999' });
    await canvas.findByText(/No matching flight/);
  },
};
export const NoDirectFlights: Story = {
  play: async ({ canvas }) => {
    await search(canvas, { ...byRoute, to: 'KTM' });
    await canvas.findByText(/No matching flight/);
  },
};
export const NumberSearchFailed: Story = {
  parameters: searchFailure(502, 'Flight search failed (HTTP 502).'),
  play: async ({ canvas }) => {
    await search(canvas, byNumber);
    await canvas.findByRole('alert');
  },
};
export const RouteSearchRateLimited: Story = {
  parameters: searchFailure(429, 'Flight search quota or rate limit reached.'),
  play: async ({ canvas }) => {
    await search(canvas, byRoute);
    await canvas.findByRole('alert');
  },
};
export const BudgetExhausted: Story = {
  parameters: searchFailure(429, 'Not enough monthly budget: 500 of 500 units used.'),
  play: async ({ canvas }) => {
    await search(canvas, byNumber);
    await canvas.findByRole('alert');
  },
};
export const NarrowRoute: Story = {
  globals: { viewport: { value: 'narrow', isRotated: false } },
  play: ({ canvas }) => fillSearch(canvas, byRoute),
};
