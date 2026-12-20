import type { ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import { http } from 'msw';
import { StatusRefresh } from '@/pages/Settings';
import { api } from '@/utils/api';
import { connection, flight, onward, report } from './fixtures';
import { failure } from './network';
import { scenarios } from './scenarios';
import { overview, pending } from './store';

function Refresh({ flights, disabled, usage, reports }: Pick<ComponentProps<typeof StatusRefresh>, 'flights' | 'disabled'> &
  Pick<typeof overview, 'usage' | 'reports'>) {
  return (
    <section className="panel pref stack">
      <StatusRefresh
        flights={flights} disabled={disabled} data={{ ...overview, usage, reports }}
        onRefresh={(id) => api<void>('/api/refresh', { id })}
      />
    </section>
  );
}

const meta = {
  title: 'Components/Settings/Status refresh', component: Refresh, subcomponents: { StatusRefresh },
  parameters: { layout: 'padded' },
  args: { flights: connection, disabled: false, usage: overview.usage, reports: overview.reports },
} satisfies Meta<typeof Refresh>;
export default meta;
type Story = StoryObj<typeof meta>;

const oslo = flight({ from: 'OSL', number: 'SK805', airline: 'SAS' });

async function refresh({ canvasElement }: { canvasElement: HTMLElement }) {
  await userEvent.click(within(canvasElement).getByRole('button', { name: 'Refresh' }));
}

const examples = {
  SelectFlight: {},
  SingleFlight: { args: { flights: [flight()] } },
  NoEligibleFlight: { args: { flights: onward } },
  Disabled: { args: { disabled: true } },
  AllowanceExhausted: { args: { usage: { ...overview.usage, used: overview.usage.limit } } },
  AirportBoard: {
    args: {
      flights: [oslo],
      usage: { provider: 'AeroDataBox', enabled: true, used: 30, limit: 200, china: true, chinaCalls: 14, japan: true },
      reports: { [oslo.id]: [report({ source: 'Avinor', gate: 'F16', terminal: '1' })] },
    },
  },
  Checking: { parameters: { msw: { handlers: [http.post('/api/refresh', pending)] } }, play: refresh },
  Refreshed: { play: refresh },
  Failed: {
    parameters: { msw: { handlers: [http.post('/api/refresh', () => failure('Provider temporarily unavailable.'))] } },
    play: refresh,
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Status refresh', ...scenarios(examples, meta.args) };
