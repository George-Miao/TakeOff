import type { Meta } from '@storybook/react-vite';
import { Brand } from '@/components/Shell';

const meta = {
  title: 'Components/Shared/Brand', component: Brand,
  parameters: { layout: 'centered' },
  args: { variant: 'wordmark', as: 'footer' },
  argTypes: {
    variant: { control: 'radio', options: ['wordmark', 'about'] },
    as: { control: 'radio', options: ['header', 'footer'], if: { arg: 'variant', eq: 'about' } },
  },
} satisfies Meta<typeof Brand>;
export default meta;

export const Playground = { name: 'Brand' };
