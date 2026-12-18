import { http, HttpResponse } from 'msw';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { defaults, type Settings } from '@shared/model';
import { paths, tripRoute } from '@shared/navigation';
import { Profile } from '@/pages/Profile';
import { publicIdentity, publicTrip } from '../server/profile';
import { connection, history, id, instant, now, onward, report } from './fixtures';
import { failure } from './network';
import { phone, scene, visible } from './scenes';
import { pending, traveler, type Scenario } from './store';

const meta = {
  title: 'Views/Public profile', component: Profile,
  parameters: { path: paths.profile, session: {} },
} satisfies Meta<typeof Profile>;
export default meta;
type Story = StoryObj<typeof meta>;
const both = { ...defaults, ...traveler, showStats: true, showTrips: true };
const trips = { ...defaults, showTrips: true };
const stats = { ...defaults, showStats: true };
const sharedPath = `${paths.trip}/${tripRoute(connection)}`;
function shared(settings: Settings = both, extra: Scenario = {}) {
  return scene({ ...extra, data: { ...extra.data, settings } });
}

export const FlightsAndStatistics: Story = {
  ...shared(),
  async play({ canvasElement }) {
    const canvas = within(canvasElement);
    await visible(await canvas.findByRole('heading', { name: 'Next trip' }));
    await visible(canvas.getByRole('link', { name: 'Logbook' }));
  },
};
export const LogbookTab = scene({ data: { settings: both } }, paths.profileLogbook);
export const TripsOnly = shared(trips);
export const NameOnly = shared({ ...trips, displayName: traveler.displayName });
export const AvatarOnly = shared({ ...stats, avatar: traveler.avatar });
export const SharedTrip: Story = {
  parameters: {
    path: sharedPath,
    msw: {
      handlers: [http.post('/api/trip', () => HttpResponse.json({
        ...publicIdentity('', both),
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
export const SharedTripOnPhone: Story = { ...SharedTrip, globals: phone };
export const RevokedTrip: Story = {
  parameters: {
    path: `${sharedPath}-2`,
    msw: { handlers: [http.post('/api/trip', () => failure('Not shared.', 404))] },
  },
};
export const StatisticsOnly = shared(stats);
export const EmptyTrips = shared(trips, { flights: history });
export const EmptyStatistics = shared(stats, { flights: connection });
export const NoSharedFlights = shared(both, { flights: [] });
export const HiddenConnection: Story = {
  ...shared(both, { flights: [{ ...connection[0], hidden: true }, connection[1], ...onward] }),
  async play({ canvasElement }) {
    const canvas = within(canvasElement);
    await visible(await canvas.findByRole('heading', { name: 'Next trip' }));
    await expect(canvas.queryByText('LHR')).not.toBeInTheDocument();
    await visible(within(canvas.getByRole('article')).getByText('CDG'));
  },
};
export const UnpublishedSchedule = shared(trips, { flights: connection.map((f) => ({ ...f, source: 'aerodatabox' })) });
export const RegionalDelay = shared(both, {
  data: {
    reports: {
      [id(1)]: [report({ source: 'AeroDataBox', status: 'delayed', departure: instant(160), arrival: instant(575) })],
    }
  }
});
export const NotShared = scene({});
export const Offline = scene({ online: false });
export const OfflineTrip = scene({ online: false }, sharedPath);
export const UnavailableTrip: Story = {
  parameters: {
    path: sharedPath,
    msw: { handlers: [http.post('/api/trip', () => failure('Unavailable.'))] },
  },
};
export const Loading: Story = { parameters: { msw: { handlers: [http.get('/api/profile', pending)] } } };
export const LoadingLogbook: Story = { parameters: { ...Loading.parameters, path: paths.profileLogbook } };
export const Unavailable: Story = { parameters: { msw: { handlers: [http.get('/api/profile', () => failure('Unavailable.'))] } } };
export const OnPhone: Story = { ...FlightsAndStatistics, globals: phone };
export const LogbookOnPhone: Story = { ...LogbookTab, globals: phone };
