import type { Meta, StoryObj } from '@storybook/react-vite';
import { Direction } from '@/travel/Itinerary';

const meta = {
  title: 'Components/Flights/Direction', component: Direction,
  parameters: { layout: 'centered' },
  args: { side: 'departure' },
  argTypes: { side: { options: ['departure', 'arrival'], control: 'radio' } },
  render: ({ side }) => <span data-side={side}><Direction side={side} /></span>,
} satisfies Meta<typeof Direction>;
export default meta;
export const Playground: StoryObj<typeof meta> = { name: 'Direction' };
