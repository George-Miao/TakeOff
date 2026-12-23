import { useMemo, useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { statistics } from '@shared/stats';
import { MapCameraProvider } from '@/components/Globe';
import { Activity } from '@/history/Activity';
import { Period } from '@/history/Period';
import { Reports } from '@/history/Reports';
import { Summary } from '@/history/Summary';
import { ownerReport } from '@/history/report';
import { ownerRoutes } from '@/history/routes';
import { useAnimatedResize } from '@/hooks/useAnimatedResize';
import { useSplitView } from '@/hooks/useSplitView';
import { logbooks } from './reportData';
import { narrow, phone, select, tablet, visible } from './scenes';
import { scenarios } from './scenarios';

function ReportsPreview({ sample = 'Frequent', map = false }: { sample?: keyof typeof logbooks; map?: boolean }) {
  const split = useSplitView();
  const page = useRef<HTMLElement>(null);
  const resize = useAnimatedResize();
  const [year, setYear] = useState('all');
  const flights = logbooks[sample];
  const years = useMemo(() => [...new Set(flights.map((f) => f.date.slice(0, 4)))].sort().reverse(), [flights]);
  const entries = useMemo(() => year === 'all' ? flights : flights.filter((leg) => leg.date.startsWith(year)), [year, flights]);
  const stats = useMemo(() => statistics(entries), [entries]);
  const data = useMemo(() => ownerReport(flights, year), [flights, year]);
  const routes = useMemo(() => map ? ownerRoutes(entries, {}) : [], [map, entries]);

  function changeYear(next: string) {
    const frame = page.current!.querySelector<HTMLElement>('.lb-hero') ?? page.current!;
    resize(frame, () => setYear(next), true);
  }

  const controls = <Period years={years} value={year} onChange={changeYear} />;
  const reports = <Reports report={data} stats={stats} year={year} />;
  if (!map) return (
    <main ref={page} className="lb" style={{ maxWidth: 1100, padding: 'var(--space-section)', marginInline: 'auto' }}>
      <div className="row">{controls}</div>
      {reports}
    </main>
  );
  return (
    <MapCameraProvider wide={split}>
      <div className="app-shell" data-layout={split ? 'split' : 'mobile'}>
        <main className="main wrap">
          <section ref={page} className="lb map-page" aria-label="Flight statistics">
            <Summary year={year} stats={stats} routes={routes} controls={controls} reports={reports} />
          </section>
        </main>
      </div>
    </MapCameraProvider>
  );
}

const meta = {
  title: 'Components/Logbook/Reports', component: ReportsPreview, subcomponents: { Reports, Activity },
} satisfies Meta<typeof ReportsPreview>;
export default meta;
type Story = StoryObj<typeof meta>;

const examples = {
  Lifetime: {},
  MonthlyActivity: {
    globals: phone,
    async play({ canvasElement }) {
      const activity = within(within(canvasElement).getByRole('region', { name: 'Flight activity' }));
      const calendar = within(activity.getByRole('group', { name: 'Monthly activity' }));
      const peak = calendar.getByRole('button', { name: 'Sep 2025: 7 flights' });
      await userEvent.click(peak);
      await userEvent.keyboard('{ArrowDown}');
      await expect(calendar.getByRole('button', { name: /Sep 2024:/ })).toHaveFocus();
      await visible(activity.getByText('2024 total'));
      await visible(activity.getByText('29 flights'));
      await userEvent.keyboard('{ArrowUp}');
      await expect(peak).toHaveFocus();
      await visible(activity.getByText('45 flights'));
    },
  },
  Aircraft: {
    async play({ canvasElement }) {
      const fleet = within(within(canvasElement).getByRole('region', { name: 'Most flown' }));
      await userEvent.click(fleet.getByRole('button', { name: 'Aircraft' }));
      await visible(await fleet.findByText('777-300ER'));
      await visible(fleet.getByRole('img', { name: /of ranked flights/ }));
    },
  },
  Distance: {
    async play({ canvasElement }) {
      await select(canvasElement, 'Activity metric', 'Distance');
      await select(canvasElement, 'Rank by', 'Distance');
    },
  },
  YearComparison: {
    async play({ canvasElement }) {
      await select(canvasElement, 'Statistics period', '2025');
      const activity = within(within(canvasElement).getByRole('region', { name: 'Flight activity' }));
      await userEvent.click(await activity.findByRole('button', { name: /Sep 2025: 7 flights, 2024:/ }));
      await visible(activity.getByText('Sep 2024'));
      await visible(activity.getByText('1 flight'));
    },
  },
  ArrivalBreakdown: {
    async play({ canvasElement }) {
      await select(canvasElement, 'Arrival breakdown', 'By airline');
      const canvas = within(canvasElement);
      for (const name of ['On time by airline', 'Airlines']) {
        const list = await canvas.findByRole('list', { name });
        await expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
        // Overlay scrollbars paint inside the scrollport, unlike classic scrollbars.
        const edge = list.getBoundingClientRect().left + list.clientWidth;
        const value = list.querySelector('li > b')!.getBoundingClientRect();
        await expect(edge - value.right).toBeGreaterThanOrEqual(8);
      }
    },
  },
  RepeatAircraft: {
    async play({ canvasElement }) {
      await userEvent.click(within(canvasElement).getByRole('button', { name: 'Tails' }));
      await select(canvasElement, 'Rank by', 'Distance');
    },
  },
  RecordDetails: {
    async play({ canvasElement }) {
      await userEvent.click(within(canvasElement).getByRole('button', { name: /Longest flight/ }));
      await visible(await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: /Longest flight/ }));
    },
  },
  FirstFlight: { args: { sample: 'FirstFlight' } },
  DivertedRecord: {
    args: { sample: 'Diverted' },
    async play({ canvasElement }) {
      const record = await within(canvasElement).findByRole('button', { name: /Longest flight/ });
      await expect(record).toHaveAccessibleName(/JFK to MAN/);
    },
  },
  UnknownDistance: { args: { sample: 'UnknownDistance' } },
  PartialCoverage: { args: { sample: 'PartialCoverage' } },
  NoArrivalTimes: { args: { sample: 'NoArrivalTimes' } },
  OnTime: {
    args: { sample: 'OnTime' },
    async play({ canvasElement }) {
      const arrivals = within(within(canvasElement).getByRole('region', { name: 'Arrival report' }));
      await visible(arrivals.getByText('100%'));
      await visible(arrivals.getByText('0m', { selector: 'strong' }));
    },
  },
  AllLate: { args: { sample: 'AllLate' } },
  LongDelayOnPhone: {
    args: { sample: 'LongDelay' },
    globals: narrow,
    async play({ canvasElement }) {
      const arrivals = within(within(canvasElement).getByRole('region', { name: 'Arrival report' }));
      await visible(arrivals.getByText('103h 7m'));
      await visible(arrivals.getByRole('img', { name: /Arrivals by minutes/ }));
    },
  },
  WithRouteMap: { args: { map: true } },
  OnTablet: { globals: tablet },
  OnPhone: { globals: phone },
  OnSmallPhone: {
    globals: narrow,
    async play({ canvasElement }) {
      const canvas = within(canvasElement);
      await select(canvasElement, 'Activity metric', 'Late arrivals');
      await canvasElement.ownerDocument.fonts.ready;
      const title = canvas.getByRole('heading', { name: 'Flight activity' }).getBoundingClientRect();
      const metric = canvas.getByRole('combobox', { name: 'Activity metric' }).getBoundingClientRect();
      await expect(title.right).toBeLessThan(metric.left);
      await expect(title.bottom).toBeGreaterThan(metric.top);
    },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Reports', ...scenarios(examples) };
