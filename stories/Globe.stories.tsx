import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { Globe } from '@/components/Globe';
import { ownerRoutes } from '@/history/routes';
import { Period } from '@/history/Period';
import { history, now, tracks } from './fixtures';
import { phone, select, visible } from './scenes';
import { scenarios } from './scenarios';

const direct = { from: 'JFK', to: 'LHR' };

const world = ownerRoutes(history, {});

const meta = {
  title: 'Components/Maps/Globe',
  component: Globe,
  args: { routes: world },
  decorators: [(Story) => <div style={{ height: 'min(68dvh, 580px)' }}><Story /></div>],
} satisfies Meta<typeof Globe>;
export default meta;
type Story = StoryObj<typeof meta>;

function YearSwitcher() {
  const [year, setYear] = useState('all');
  const selected = year === 'all' ? history : history.filter((leg) => leg.date.startsWith(year));
  return (
    <div style={{ height: '100%', position: 'relative' }}>
      <Globe routes={ownerRoutes(selected, {})} viewKey={year} />
      <div className="lb-tools" style={{ position: 'absolute', top: 14, left: 20, color: 'white' }}>
        <Period years={['2026', '2025', '2024', '2023']} value={year} onChange={setYear} />
      </div>
    </div>
  );
}

const examples = {
  Network: {},
  EmptyOrbit: { args: { routes: [] } },
  DirectRoute: { args: { routes: [direct] } },
  RecordedTrack: { args: { routes: [{ ...direct, paths: tracks.ready.track!.paths }] } },
  LivePosition: {
    args: { routes: [{ ...direct, paths: tracks.recording.track!.paths, position: [52.8, -37, now] }] },
  },
  MissingCoordinates: { args: { routes: [{ from: 'ZZZZ', to: 'LHR' }, { from: 'ZZZX', to: 'ZZZY' }] } },
  DateLine: { args: { routes: [{ from: 'NRT', to: 'SFO' }, { from: 'AKL', to: 'HNL' }] } },
  SmallIslands: { args: { routes: [{ from: 'OKA', to: 'ISG' }, { from: 'ISG', to: 'MMY' }] }, globals: phone },
  NearbyAirports: { args: { routes: [{ from: 'JFK', to: 'EWR' }, { from: 'LGA', to: 'JFK' }] } },
  BusyHub: {
    args: { routes: ['LHR', 'AMS', 'EWR', 'HEL', 'ZRH', 'BCN', 'ARN', 'KEF', 'BUD', 'DUB', 'IST', 'LIS', 'OSL', 'MAD', 'FCO', 'VIE', 'ATH'].map((to) => ({ from: 'CDG', to })) },
  },
  Fullscreen: {
    async play({ canvasElement }) {
      await userEvent.click(within(canvasElement).getByRole('button', { name: 'Expand globe' }));
      await visible(await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Expanded globe' }));
    },
  },
  KeyboardZoom: {
    args: { routes: [direct] },
    async play({ canvasElement }) {
      const map = within(canvasElement).getByRole('img', { name: /World globe/ });
      map.focus();
      await userEvent.keyboard('++{ArrowRight}');
      await expect(map).toHaveFocus();
    },
  },
  TransitionBetweenYears: {
    render: () => <YearSwitcher />,
    play: ({ canvasElement }) => select(canvasElement, 'Statistics period', '2026'),
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Globe', ...scenarios(examples) };
