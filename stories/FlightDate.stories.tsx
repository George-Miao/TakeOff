import type { Meta, StoryObj } from '@storybook/react-vite';
import { FlightDate } from '@/travel/Itinerary';

const meta = {
  title: 'Components/Flights/Flight date', component: FlightDate,
  parameters: { layout: 'centered' },
  args: { day: '2026-06-15' },
} satisfies Meta<typeof FlightDate>;
export default meta;
export const Playground: StoryObj<typeof meta> = { name: 'Flight date' };
