import type { Meta } from '@storybook/react-vite';
import { paths } from '@shared/navigation';
import { PageSkeleton } from '@/components/Skeleton';
import { useSplitView } from '@/hooks/useSplitView';
import { narrow, phone } from './scenes';

function Embedded({ page }: { page: string }) {
  const split = useSplitView();
  return (
    <div className="app-shell" data-layout={split ? 'split' : 'mobile'}>
      <main className="wrap main"><PageSkeleton page={page} /></main>
    </div>
  );
}

const meta = {
  title: 'Components/Shared/PageSkeleton', component: PageSkeleton,
  args: { page: paths.flights, variant: 'opening' },
  argTypes: {
    variant: { control: 'radio', options: ['opening', 'embedded'] },
    page: { control: 'select', options: [paths.flights, paths.logbook, paths.settings, paths.profile, paths.profileLogbook] },
  },
  render: (args) => args.variant === 'opening' ? <PageSkeleton {...args} /> : <Embedded page={args.page} />,
} satisfies Meta<typeof PageSkeleton>;
export default meta;

export const Playground = { name: 'PageSkeleton' };
export const Logbook = { args: { page: paths.logbook } };
export const LogbookOnPhone = { ...Logbook, globals: phone };
export const LogbookOnSmallPhone = { ...Logbook, globals: narrow };
