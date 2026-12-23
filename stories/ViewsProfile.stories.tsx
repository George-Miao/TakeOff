import { http, HttpResponse } from 'msw';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { defaults, type Settings } from '@shared/model';
import { paths, profilePath, tripRoute } from '@shared/navigation';
import { Profile } from '@/pages/Profile';
import { publicIdentity, publicTrip } from '../server/profile';
import { connection, history, id, instant, now, onward, report } from './fixtures';
import { failure } from './network';
import { logbooks } from './reportData';
import { phone, scene, select, visible } from './scenes';
import { pending, traveler, type Scenario } from './store';
import { scenarios } from './scenarios';

const meta = {
  title: 'Views/Public profile', component: Profile,
  parameters: { path: profilePath('morgan'), session: {} },
} satisfies Meta<typeof Profile>;
export default meta;
type Story = StoryObj<typeof meta>;

const both = { ...defaults, ...traveler, showStats: true, showTrips: true };

const trips = { ...defaults, showTrips: true };

const stats = { ...defaults, showStats: true };

const sharedPath = `${paths.trip}/${tripRoute(connection)}-r7_T-9Lp`;

function shared(settings: Settings = both, extra: Scenario = {}) {
  return scene({ ...extra, data: { ...extra.data, settings } });
}

const FlightsAndStatistics: Story = {
  ...shared(),
  async play({ canvasElement }) {
    const canvas = within(canvasElement);
    await visible(await canvas.findByRole('heading', { name: 'Next trip' }));
    await visible(canvas.getByRole('link', { name: 'Logbook' }));
  },
};

const LogbookTab: Story = {
  ...scene({ data: { settings: both } }, profilePath('morgan', true)),
  async play({ canvasElement }) {
    const canvas = within(canvasElement);
    const header = within(await canvas.findByRole('region', { name: 'Flight map and totals' }));
    await visible(header.getByRole('region', { name: 'Milestones' }));
    for (const name of ['Flight activity', 'Most flown', 'Arrival report', 'Personal records']) {
      await visible(canvas.getByRole('region', { name }));
    }
    const records = within(canvas.getByRole('region', { name: 'Personal records' }));
    await visible(records.getByText('Longest flight'));
    await expect(records.queryByRole('button')).not.toBeInTheDocument();
    await expect(canvas.queryByRole('heading', { name: 'Entries' })).not.toBeInTheDocument();
  },
};

const SharedTrip: Story = {
  parameters: {
    path: sharedPath,
    msw: {
      handlers: [http.post('/api/trip', () => HttpResponse.json({
        ...publicIdentity('', both),
        publicKey: 'storybook',
        trips: [publicTrip(connection, {
          [connection[0].id]: [report({
            status: 'delayed', departure: instant(155), arrival: instant(565),
            gate: '12', terminal: '8', arrivalGate: 'C54', arrivalTerminal: '5',
          })],
          [connection[1].id]: [report({
            departure: instant(645), arrival: instant(700), gate: 'A17', arrivalGate: 'D6', arrivalTerminal: '2D',
          })],
        }, 'link', now)],
      }))],
    },
  },
};

const Loading: Story = { parameters: { msw: { handlers: [http.get('/api/profile/:handle', pending)] } } };

const examples = {
  FlightsAndStatistics,
  LogbookTab,
  TripsOnly: shared(trips),
  NameOnly: shared({ ...trips, displayName: traveler.displayName }),
  AvatarOnly: shared({ ...stats, avatar: traveler.avatar }),
  SharedTrip,
  SharedTripOnPhone: { ...SharedTrip, globals: phone },
  TripAlerts: {
    ...SharedTrip,
    async play({ canvasElement }) {
      const button = await within(canvasElement).findByRole('button', { name: 'Trip alerts' });
      await waitFor(() => expect(button).toBeEnabled());
      await userEvent.click(button);
      await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'));
    },
  },
  RevokedTrip: {
    parameters: {
      path: sharedPath,
      msw: { handlers: [http.post('/api/trip', () => failure('Not shared.', 404))] },
    },
  },
  StatisticsOnly: {
    ...shared(stats, { flights: logbooks.Frequent }),
    async play({ canvasElement }) {
      const canvas = within(canvasElement);
      await select(canvasElement, 'Statistics period', '2025');
      await visible(await canvas.findByRole('button', { name: 'Sep 2025: 7 flights, 2024: 1 flight' }));
      await expect(canvas.queryByRole('button', { name: 'Tails' })).not.toBeInTheDocument();
      await userEvent.click(canvas.getByRole('button', { name: 'Aircraft' }));
      await visible(await canvas.findByText('777-300ER'));
      await select(canvasElement, 'Arrival breakdown', 'By airline');
      await visible(await canvas.findByRole('list', { name: 'On time by airline' }));
    },
  },
  EmptyTrips: shared(trips, { flights: history }),
  EmptyStatistics: shared(stats, { flights: connection }),
  NoSharedFlights: shared(both, { flights: [] }),
  HiddenConnection: {
    ...shared(both, { flights: [{ ...connection[0], hidden: true }, connection[1], ...onward] }),
    async play({ canvasElement }) {
      const canvas = within(canvasElement);
      await visible(await canvas.findByRole('heading', { name: 'Next trip' }));
      await expect(canvas.queryByText('LHR')).not.toBeInTheDocument();
      await visible(within(canvas.getByRole('article')).getByText('CDG'));
    },
  },
  UnpublishedSchedule: shared(trips, { flights: connection.map((f) => ({ ...f, source: 'aerodatabox' })) }),
  RegionalDelay: shared(both, {
    data: {
      reports: {
        [id(1)]: [report({ source: 'AeroDataBox', status: 'delayed', departure: instant(160), arrival: instant(575) })],
      }
    }
  }),
  NotShared: scene({}),
  Offline: scene({ online: false }),
  OfflineTrip: scene({ online: false }, sharedPath),
  UnavailableTrip: {
    parameters: {
      path: sharedPath,
      msw: { handlers: [http.post('/api/trip', () => failure('Unavailable.'))] },
    },
  },
  Loading,
  LoadingLogbook: { parameters: { ...Loading.parameters, path: profilePath('morgan', true) } },
  Unavailable: { parameters: { msw: { handlers: [http.get('/api/profile/:handle', () => failure('Unavailable.'))] } } },
  OnPhone: { ...FlightsAndStatistics, globals: phone },
  LogbookOnPhone: { ...LogbookTab, globals: phone },
} satisfies Record<string, Story>;

export const Playground = { name: 'Public profile', ...scenarios(examples) };
