import { useState, type ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { checkFrequency, defaults } from '@shared/model';
import { FrequencyPicker } from '@/components/FrequencyPicker';
import { connection, flight } from './fixtures';
import { narrow } from './scenes';
import { scenarios } from './scenarios';

function Preview({ flight, defaultFrequency, ...props }: Omit<ComponentProps<typeof FrequencyPicker>, 'onChange'>) {
  const [value, change] = useState(flight ? flight.checkFrequency : defaultFrequency);
  return (
    <section className="panel pref" style={{ maxWidth: 460 }}>
      <FrequencyPicker
        {...props}
        defaultFrequency={flight ? defaultFrequency : value ?? defaultFrequency}
        flight={flight && { ...flight, checkFrequency: value }}
        onChange={change}
      />
    </section>
  );
}

const meta = {
  title: 'Components/Shared/Frequency picker', component: Preview, subcomponents: { FrequencyPicker },
  parameters: { layout: 'padded' },
  args: { defaultFrequency: defaults.checkFrequency, provider: 'FlightAware', alerts: false, disabled: false },
} satisfies Meta<typeof Preview>;
export default meta;

const examples = {
  Settings: {},
  PersonalLimit: { args: { monthlyLimit: 350 } },
  Inherited: { args: { flight: flight(), defaultFrequency: 'low' }, globals: narrow },
  Override: { args: { flight: flight({ checkFrequency: 'high' }) }, globals: narrow },
  Connection: {
    args: { flight: connection[0], connections: [{ ...connection[1], checkFrequency: 'low' }] },
    globals: narrow,
  },
  RegionalPolling: { args: { provider: 'AeroDataBox', monthlyLimit: 400 } },
  RegionalLimit: { args: { provider: 'AeroDataBox', monthlyLimit: 180 }, globals: narrow },
  RegionalFlight: { args: { provider: 'AeroDataBox', flight: flight({ source: 'manual' }) } },
  NoKey: { args: { provider: 'None' } },
  WebhookCoverage: { args: { provider: 'AeroDataBox', alerts: true } },
  DateOnly: { args: { flight: flight({ departure: undefined, arrival: undefined }) } },
  MissingNumber: { args: { flight: flight({ number: '' }) } },
  PartialTrip: { args: { flight: flight({ number: '' }), connections: [connection[1]] }, globals: narrow },
  Disabled: { args: { disabled: true } },
} satisfies Record<string, StoryObj<typeof meta>>;

const playground = scenarios(examples, meta.args);
export const Playground = {
  name: 'Frequency picker',
  ...playground,
  argTypes: {
    ...playground.argTypes,
    field_defaultFrequency: { name: 'DefaultFrequency', control: 'radio', options: checkFrequency.options },
    field_flight_checkFrequency: { name: 'flight.checkFrequency', control: 'radio', options: checkFrequency.options },
    field_provider: { name: 'Provider', control: 'radio', options: ['None', 'FlightAware', 'AeroDataBox'] },
  },
};
