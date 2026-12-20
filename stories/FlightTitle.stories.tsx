import type { Meta } from '@storybook/react-vite';
import { FlightTitle } from '@/travel/FlightDetail';
import { booked, codeshare } from './flightCases';
import { narrow } from './scenes';
import { scenarios } from './scenarios';

const meta = {
  title: 'Components/Flights/Flight title', component: FlightTitle,
  parameters: { layout: 'padded' },
  args: { flight: booked },
  decorators: [(Story) => <h2><Story /></h2>],
} satisfies Meta<typeof FlightTitle>;
export default meta;

export const Playground = { name: 'Flight title', ...scenarios({
  Scheduled: {},
  Codeshare: { args: { flight: codeshare }, globals: narrow },
  NoNumber: { args: { flight: { ...booked, number: '' } } },
  MissingFlight: { args: { flight: undefined } },
}, meta.args) };
