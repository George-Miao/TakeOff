import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { http } from 'msw';
import { TripAlerts } from '@/components/TripAlerts';
import { failure } from './network';
import { scenarios } from './scenarios';
import { scene } from './scenes';
import { pending } from './store';

const meta = {
  title: 'Components/Flights/Trip alerts',
  component: TripAlerts,
  parameters: { panel: 'inset', session: {} },
  args: { token: '20260615-JFK-CDG-r7_T-9Lp', publicKey: 'storybook' },
  render: (props) => (
    <div className="tf-section-head">
      <h2>Itinerary</h2><div>2 legs</div>
      <TripAlerts {...props} />
    </div>
  ),
} satisfies Meta<typeof TripAlerts>;
export default meta;

async function toggle({ canvasElement }: { canvasElement: HTMLElement }) {
  const button = within(canvasElement).getByRole('button', { name: 'Trip alerts' });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
}

const examples = {
  Off: {},
  On: scene({ push: 'subscribed' }),
  Enabling: { parameters: { msw: { handlers: [http.post('/api/trip/push', pending)] } }, play: toggle },
  PermissionDenied: {
    ...scene({ push: 'denied' }),
    async play(context) {
      await toggle(context);
      await expect(await within(context.canvasElement).findByRole('alert')).toHaveTextContent('Allow notifications');
    },
  },
  Unsupported: { ...scene({ push: 'unavailable' }), play: toggle },
  Failed: {
    parameters: { msw: { handlers: [http.post('/api/trip/push', () => failure('Trip alerts are unavailable.'))] } },
    play: toggle,
  },
} satisfies Record<string, StoryObj<typeof meta>>;

export const Playground = { name: 'Trip alerts', ...scenarios(examples, meta.args) };
