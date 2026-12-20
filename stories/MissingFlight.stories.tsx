import type { Meta } from '@storybook/react-vite';
import { MissingFlight } from '@/travel/FlightDetail';
import { narrow } from './scenes';
import { scenarios } from './scenarios';

const meta = {
  title: 'Components/Flights/Missing flight', component: MissingFlight,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof MissingFlight>;
export default meta;

export const Playground = { name: 'Missing flight', ...scenarios({
  NotInLogbook: {},
  SmallPhone: { globals: narrow },
}, {}) };
