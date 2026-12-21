import type { Meta, StoryObj } from '@storybook/react-vite';
import { http } from 'msw';
import { expect, fn } from 'storybook/test';
import { Lookup } from '@/travel/Lookup';
import { pending } from './store';
import { failure } from './network';
import { press } from './editor';
import { byNumber, byRoute, fillSearch, search, searchResults } from './editorSearch';
import { scenarios } from './scenarios';

const meta = {
  title: 'Components/Editor/Lookup',
  component: Lookup,
  parameters: {
    layout: 'padded',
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

const examples = {
  FlightNumber: {},
  DirectRoute: { play: ({ canvas }) => press(canvas, 'Route') },
  NoProvider: {
    args: { searchEnabled: false },
    async play({ canvas }) {
      await expect(canvas.getByRole('button', { name: 'Search flights' })).toBeDisabled();
      await expect(canvas.getByRole('button', { name: 'Manual' })).toBeEnabled();
    },
  },
  Offline: { args: { online: false } },
  OfflineRoute: {
    args: { online: false },
    play: ({ canvas }) => fillSearch(canvas, byRoute),
  },
  SwappedAirports: {
    play: async ({ canvas }) => {
      await fillSearch(canvas, byRoute);
      await press(canvas, 'Swap airports');
    },
  },
  InvalidNumber: {
    play: async ({ canvas }) => {
      await search(canvas, { ...byNumber, number: 'BA' });
      await expect(canvas.getByRole('textbox')).toBeInvalid();
    },
  },
  SameAirport: {
    play: async ({ canvas }) => {
      await search(canvas, { ...byRoute, to: byRoute.from });
      await canvas.findByRole('alert');
    },
  },
  Searching: {
    parameters: { msw: { handlers: [http.post('*/api/search', pending)] } },
    play: async ({ canvas }) => {
      await search(canvas, byNumber);
      await canvas.findByRole('button', { name: /Searching/ });
    },
  },
  NumberResult: {
    play: async ({ canvas }) => {
      await search(canvas, byNumber);
      await canvas.findByRole('button', { name: /BA178/ });
    },
  },
  RouteResults: {
    parameters: searchResults('AeroDataBox'),
    play: async ({ canvas }) => {
      await search(canvas, byRoute);
      await canvas.findByRole('heading', { name: 'Choose your flight' });
    },
  },
  NoMatches: {
    play: async ({ canvas }) => {
      await search(canvas, { ...byNumber, number: 'BA9999' });
      await canvas.findByText(/No matching flight/);
    },
  },
  NoDirectFlights: {
    play: async ({ canvas }) => {
      await search(canvas, { ...byRoute, to: 'KTM' });
      await canvas.findByText(/No matching flight/);
    },
  },
  NumberSearchFailed: {
    parameters: searchFailure(502, 'Flight search failed (HTTP 502).'),
    play: async ({ canvas }) => {
      await search(canvas, byNumber);
      await canvas.findByRole('alert');
    },
  },
  RouteSearchRateLimited: {
    parameters: searchFailure(429, 'Flight search quota or rate limit reached.'),
    play: async ({ canvas }) => {
      await search(canvas, byRoute);
      await canvas.findByRole('alert');
    },
  },
  BudgetExhausted: {
    parameters: searchFailure(429, 'Not enough monthly budget: 500 of 500 units used.'),
    play: async ({ canvas }) => {
      await search(canvas, byNumber);
      await canvas.findByRole('alert');
    },
  },
  NarrowRoute: {
    globals: { viewport: { value: 'narrow', isRotated: false } },
    play: ({ canvas }) => fillSearch(canvas, byRoute),
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Lookup', ...scenarios(examples, meta.args) };
