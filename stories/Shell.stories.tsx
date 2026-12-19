import type { Meta, StoryObj } from '@storybook/react-vite';
import { useLocation } from 'react-router';
import { paths } from '@shared/navigation';
import { About, Brand, MissingPage, Shell } from '@/components/Shell';
import { phone } from './scenes';
import { scenarios } from './scenarios';

const meta = {
  title: 'Components/Shared/Shell', component: Shell,
  subcomponents: { About, Brand },
  args: { mobile: false, page: paths.flights, children: <About /> },
  render: function Navigation(args) {
    const { pathname } = useLocation();
    return <Shell {...args} page={pathname} />;
  },
} satisfies Meta<typeof Shell>;
export default meta;
type Story = StoryObj<typeof meta>;

const examples = {
  Owner: {},
  MobileTabs: { args: { mobile: true }, globals: phone, parameters: { path: paths.settings } },
  PublicTabs: {
    args: { profile: { name: 'Morgan Lee', showTabs: true } }, parameters: { path: paths.profile },
  },
  SharedPageOnly: {
    args: { profile: { name: 'Morgan Lee', showTabs: false } }, parameters: { path: paths.profile },
  },
  SharedMobile: {
    args: { profile: { name: 'Morgan Lee', showTabs: true }, mobile: true }, globals: phone, parameters: { path: paths.profileLogbook },
  },
  PageNotFound: { render: () => <MissingPage /> },
  Wordmark: { render: () => <Brand />, parameters: { layout: 'centered' } },
  AboutHeader: { render: () => <About as="header" />, globals: phone },
  AboutFooter: { render: () => <About /> },
} satisfies Record<string, Story>;

export const Playground = { name: 'Shell', ...scenarios(examples) };
