import type { Meta, StoryObj } from '@storybook/react-vite';
import { FlightStatus, outcomes, statusLabels } from '@/travel/Itinerary';

const meta = {
  title: 'Components/Flights/Flight status', component: FlightStatus,
  parameters: { layout: 'centered' },
  args: { status: 'scheduled' },
  argTypes: { status: { options: Object.keys({ ...statusLabels, ...outcomes }), control: 'select' } },
} satisfies Meta<typeof FlightStatus>;
export default meta;
export const Playground: StoryObj<typeof meta> = { name: 'Flight status' };
