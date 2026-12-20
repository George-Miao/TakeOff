import type { Meta, StoryObj } from '@storybook/react-vite';
import { StatusBadge } from '@/components/StatusBadge';

const meta = {
  title: 'Components/Shared/Status badge',
  component: StatusBadge,
  parameters: { layout: 'centered' },
  args: { label: 'Boarding', tone: 'positive', compact: false },
  argTypes: { tone: { control: 'select', options: ['neutral', 'information', 'accent', 'positive', 'warning', 'danger', 'discovery'] } },
} satisfies Meta<typeof StatusBadge>;
export default meta;
export const Playground: StoryObj<typeof meta> = { name: 'Status badge' };
