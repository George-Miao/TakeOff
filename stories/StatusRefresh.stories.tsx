import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { http } from 'msw';
import { FlightRecord } from '@/travel/FlightDetail';
import { api } from '@/utils/api';
import { detailFrame } from './FlightFrames';
import { connection, flight, now, onward, report } from './fixtures';
import { failure } from './network';
import { scenarios } from './scenarios';
import { overview, pending } from './store';

const meta = {
  title: 'Components/Flights/Status refresh',
  component: FlightRecord,
  parameters: { panel: 'full' },
  render: (props) => (
    <div className="tf-detail tf-detail-body" style={detailFrame}>
      <FlightRecord {...props} />
    </div>
  ),
  args: {
    flight: connection[0], now, usage: overview.usage, disabled: false, edit: fn(),
    onRefresh: (id: string) => api<void>('/api/refresh', { id }),
  },
} satisfies Meta<typeof FlightRecord>;
export default meta;
type Story = StoryObj<typeof meta>;

async function refresh({ canvasElement }: { canvasElement: HTMLElement }) {
  await userEvent.click(within(canvasElement).getByRole('button', { name: 'Refresh flight status' }));
}

const examples = {
  Ready: {},
  NoProvider: {
    args: {
      usage: { provider: 'None', enabled: false, used: 0, limit: 0, china: false, chinaCalls: 0, japan: false },
      board: report({ source: 'Avinor', gate: 'F16', terminal: '1' }),
    },
    async play({ canvas }) {
      await expect(canvas.getByRole('button', { name: 'Refresh flight status' })).toBeDisabled();
      await expect(canvas.getByText(/Avinor/)).toBeVisible();
    },
  },
  OutsideWindow: { args: { flight: onward[0] } },
  Disabled: { args: { disabled: true } },
  AllowanceExhausted: { args: { usage: { ...overview.usage, used: overview.usage.limit } } },
  AirportBoard: {
    args: {
      flight: flight({ number: 'SK805', from: 'OSL', airline: 'SAS' }),
      usage: { provider: 'AeroDataBox', enabled: true, used: 30, limit: 200, china: false, chinaCalls: 0, japan: false },
      board: report({ source: 'Avinor', gate: 'F16', terminal: '1' }),
    },
  },
  Checking: { parameters: { msw: { handlers: [http.post('/api/refresh', pending)] } }, play: refresh },
  Refreshed: {
    async play(context) {
      await refresh(context);
      const canvas = within(context.canvasElement);
      await expect(await canvas.findByRole('button', { name: 'Flight status refreshed' })).toBeDisabled();
      await expect(await canvas.findByRole('button', { name: 'Refresh flight status' }, { timeout: 3500 })).toBeEnabled();
    },
  },
  Failed: {
    parameters: { msw: { handlers: [http.post('/api/refresh', () => failure('Provider temporarily unavailable.'))] } },
    async play(context) {
      await refresh(context);
      await expect(await within(context.canvasElement).findByRole('alert')).toHaveTextContent('Provider temporarily unavailable.');
    },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Status refresh', ...scenarios(examples, meta.args) };
