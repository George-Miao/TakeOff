import type { Meta, StoryObj } from '@storybook/react-vite';
import { FlightNumber } from '@/travel/Itinerary';
import { booked } from './flightCases';

const meta = {
  title: 'Components/Flights/Flight number', component: FlightNumber,
  parameters: { layout: 'centered' },
  args: { flight: booked, compact: false },
} satisfies Meta<typeof FlightNumber>;
export default meta;
export const Playground: StoryObj<typeof meta> = { name: 'Flight number' };
