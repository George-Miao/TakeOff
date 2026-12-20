import { useState } from 'react';
import type { Meta } from '@storybook/react-vite';
import { Button } from '@/components/Button';
import { FlightUpdates } from '@/travel/Board';
import { narrow } from './scenes';
import { scenarios } from './scenarios';

const meta = {
  title: 'Components/Flights/Flight updates', component: FlightUpdates,
  parameters: { layout: 'padded' },
  args: { limited: true },
  render: function Preview({ limited }) {
    const [restricted, setRestricted] = useState(limited);
    return (
      <div className="stack">
        <div style={{ background: 'var(--color-background-inverse-bold)', padding: 'var(--space-200)' }}>
          <FlightUpdates limited={restricted} />
        </div>
        <Button onClick={() => setRestricted(!restricted)}>{restricted ? 'Restore updates' : 'Limit updates'}</Button>
      </div>
    );
  },
} satisfies Meta<typeof FlightUpdates>;
export default meta;

export const Playground = { name: 'Flight updates', ...scenarios({
  Limited: {},
  Available: { args: { limited: false } },
  SmallPhone: { globals: narrow },
}, meta.args) };
