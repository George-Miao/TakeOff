import type { Meta, StoryObj } from '@storybook/react-vite';
import { useLocation } from 'react-router';
import { paths, profilePath } from '@shared/navigation';
import { Globe } from '@/components/Globe';
import { Shell } from '@/components/Shell';
import { phone } from './scenes';
import { scenarios } from './scenarios';

const meta = {
  title: 'Components/Shared/Shell', component: Shell,
  args: { mobile: false, page: paths.flights, children: <Globe routes={[]} /> },
  render: function Navigation(args) {
    const { pathname } = useLocation();
    return <Shell {...args} page={pathname} />;
  },
} satisfies Meta<typeof Shell>;
export default meta;
type Story = StoryObj<typeof meta>;

const examples = {
  Owner: {},
  MobileTabs: { args: { mobile: true, page: paths.settings }, globals: phone },
  PublicTabs: {
    args: { profile: { name: 'Morgan Lee', handle: 'morgan', showTabs: true }, page: profilePath('morgan') },
  },
  SharedPageOnly: {
    args: { profile: { name: 'Morgan Lee', showTabs: false }, page: paths.trip },
  },
  SharedMobile: {
    args: { profile: { name: 'Morgan Lee', handle: 'morgan', showTabs: true }, mobile: true, page: profilePath('morgan', true) }, globals: phone,
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Shell', ...scenarios(examples, meta.args) };
