import type { Meta, StoryObj } from '@storybook/react-vite';
import { RouteName } from '@/travel/Itinerary';

const meta = {
  title: 'Components/Flights/Route name', component: RouteName,
  parameters: { layout: 'centered' },
  args: { from: 'JFK', to: 'LHR' },
} satisfies Meta<typeof RouteName>;
export default meta;
export const Playground: StoryObj<typeof meta> = { name: 'Route name' };
