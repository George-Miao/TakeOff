import type { Meta, StoryObj } from '@storybook/react-vite';
import { useLocation } from 'react-router';
import { paths } from '@shared/navigation';
import { About, Brand, MissingPage, Shell } from '@/components/Shell';
import { phone } from './scenes';

const meta = {
  title: 'Components/Shell', component: Shell,
  subcomponents: { About, Brand },
  args: { mobile: false, page: paths.flights, children: <About /> },
  render: function Navigation(args) {
    const { pathname } = useLocation();
    return <Shell {...args} page={pathname} />;
  },
} satisfies Meta<typeof Shell>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Owner: Story = {};
export const MobileTabs: Story = { args: { mobile: true }, globals: phone, parameters: { path: paths.settings } };
export const PublicTabs: Story = {
  args: { profile: { name: 'Morgan Lee', showTabs: true } }, parameters: { path: paths.profile },
};
export const SharedPageOnly: Story = {
  args: { profile: { name: 'Morgan Lee', showTabs: false } }, parameters: { path: paths.profile },
};
export const SharedMobile: Story = {
  args: { profile: { name: 'Morgan Lee', showTabs: true }, mobile: true }, globals: phone, parameters: { path: paths.profileLogbook },
};
export const PageNotFound: Story = { render: () => <MissingPage /> };
export const Wordmark: Story = { render: () => <Brand />, parameters: { layout: 'centered' } };
export const AboutHeader: Story = { render: () => <About as="header" />, globals: phone };
export const AboutFooter: Story = { render: () => <About /> };
