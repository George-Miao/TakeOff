import type { Meta, StoryObj } from '@storybook/react-vite';
import { Carrier } from '@/travel/Itinerary';
import { booked } from './flightCases';

const meta = {
  title: 'Components/Flights/Carrier', component: Carrier,
  parameters: { layout: 'centered' },
  render: (args) => <div className="row"><Carrier {...args} /></div>,
} satisfies Meta<typeof Carrier>;
export default meta;
export const Playground: StoryObj<typeof meta> = { name: 'Carrier', args: { flight: booked } };
export const Ranking: StoryObj<typeof meta> = { args: { airline: 'British Airways' } };
