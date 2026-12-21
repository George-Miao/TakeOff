import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent } from 'storybook/test';
import type { Source, SourceResult, Sources } from '@shared/http';
import { checkFrequency, defaults, type CheckFrequency } from '@shared/model';
import { SourceEditor } from '@/components/SourceEditor';
import { RequestError } from '@/utils/api';
import { narrow, phone, visible } from './scenes';
import { scenarios } from './scenarios';
import { pending } from './store';

const sources: Sources = {
  writable: true,
  providers: {
    FlightAware: { used: 112, limit: 800, affected: 0 },
    AeroDataBox: { used: 18, limit: 400, affected: 4 },
  },
};
const partial: SourceResult = { matched: 1, missing: 1, ambiguous: 1, failed: 1 };

interface Example {
  active: Source;
  sources: Sources;
  defaultFrequency: CheckFrequency;
  alerts: boolean;
  disabled: boolean;
  pending: boolean;
  outcome?: 'partial' | 'saving' | 'failure';
}

function Preview(props: Example) {
  const [active, setActive] = useState(props.active);
  const [providers, setProviders] = useState(props.sources.providers);
  const [frequency, setFrequency] = useState(props.defaultFrequency);
  const [retry, setRetry] = useState(false);
  return (
    <section className="panel pref stack" style={{ maxWidth: 460 }}>
      <SourceEditor {...props} active={active} sources={{ ...props.sources, providers }}
        defaultFrequency={frequency} onFrequencyChange={setFrequency}
        save={async ({ provider, limit, match, checkFrequency }) => {
          if (props.outcome === 'saving') return pending();
          if (props.outcome === 'failure') throw new RequestError('Could not save your source.', 400);
          setActive(provider);
          if (checkFrequency) setFrequency(checkFrequency);
          const result = { matched: 0, missing: 0, failed: 0, ambiguous: 0 };
          if (provider !== 'None') {
            const info = providers[provider];
            if (match) {
              if (props.outcome === 'partial' && !retry) Object.assign(result, partial);
              else result.matched = info.affected;
              setRetry(true);
            }
            setProviders({ ...providers, [provider]: {
              ...info, limit: limit ?? info.limit, affected: info.affected - result.matched,
            } });
          }
          return result;
        }}
      />
    </section>
  );
}

const meta = {
  title: 'Components/Settings/Source editor', component: Preview, subcomponents: { SourceEditor },
  parameters: { layout: 'padded' },
  args: { active: 'FlightAware', sources, defaultFrequency: defaults.checkFrequency, alerts: false, disabled: false, pending: false },
} satisfies Meta<typeof Preview>;
export default meta;
type Story = StoryObj<typeof meta>;

const switchProvider: Story['play'] = async ({ canvas }) => {
  await userEvent.click(canvas.getByRole('radio', { name: 'AeroDataBox' }));
  await visible(canvas.getByRole('radiogroup', { name: 'Status check frequency' }));
  await userEvent.type(await canvas.findByLabelText('API key'), 'storybook-example');
  await expect(canvas.getByRole('radio', { name: 'Keep existing flights as-is' })).toBeChecked();
};
const matchFlights: Story['play'] = async (context) => {
  await switchProvider(context);
  const { canvas } = context;
  await userEvent.click(canvas.getByRole('radio', { name: 'Match all affected upcoming flights' }));
  await userEvent.click(canvas.getByRole('button', { name: 'Save source' }));
  await expect(canvas.getByLabelText('API key')).toHaveValue('');
};
const examples = {
  None: { args: { active: 'None' } },
  Connected: {},
  BasicPlan: { args: { active: 'AeroDataBox' }, globals: narrow },
  CustomBudget: {
    async play({ canvas }) {
      const limit = canvas.getByRole('spinbutton', { name: 'Monthly limit' });
      await userEvent.clear(limit);
      await userEvent.type(limit, '2500');
    },
  },
  Replace: {
    async play({ canvas }) {
      await userEvent.type(canvas.getByLabelText('API key'), 'storybook-replacement');
    },
  },
  Remove: {
    async play({ canvas }) {
      await userEvent.click(canvas.getByRole('radio', { name: 'None' }));
    },
  },
  SwitchProvider: { globals: phone, play: switchProvider },
  SwitchToFlightAware: {
    args: { active: 'AeroDataBox' }, globals: narrow,
    async play({ canvas }) {
      await userEvent.click(canvas.getByRole('radio', { name: 'FlightAware' }));
    },
  },
  KeepExisting: {
    async play(context) {
      await switchProvider(context);
      const { canvas } = context;
      await userEvent.click(canvas.getByRole('button', { name: 'Save source' }));
      await canvas.findByRole('button', { name: 'Match all affected upcoming flights' });
      await expect(canvas.getByLabelText('API key')).toHaveValue('');
    },
  },
  MatchAll: { play: matchFlights },
  PartialMatch: {
    globals: narrow, args: { outcome: 'partial' },
    async play(context) {
      await matchFlights(context);
      await expect(await context.canvas.findByRole('status')).toHaveTextContent('1 of 4 matched');
      await context.canvas.findByRole('button', { name: 'Retry matching' });
    },
  },
  MatchDetails: {
    globals: narrow, args: { outcome: 'partial' },
    async play(context) {
      await matchFlights(context);
      const { canvas } = context;
      await userEvent.click(await canvas.findByRole('button', { name: 'Match details' }));
      await visible(await canvas.findByText('Ambiguous'));
    },
  },
  Retry: {
    args: { outcome: 'partial' },
    async play(context) {
      await matchFlights(context);
      const { canvas } = context;
      await userEvent.click(await canvas.findByRole('button', { name: 'Match details' }));
      await userEvent.click(await canvas.findByRole('button', { name: 'Retry matching' }));
      await expect(await canvas.findByRole('status')).toHaveTextContent('3 matched');
      await expect(canvas.queryByRole('button', { name: 'Match details' })).not.toBeInTheDocument();
    },
  },
  SaveError: {
    args: { outcome: 'failure' },
    async play(context) {
      await matchFlights(context);
      await expect(await context.canvas.findByRole('alert')).toHaveTextContent('Could not save');
    },
  },
  Saving: { args: { outcome: 'saving' }, play: matchFlights },
  StorageUnavailable: { args: { active: 'None', sources: { ...sources, writable: false } } },
  PendingEdits: { args: { pending: true }, play: switchProvider },
  Offline: { args: { disabled: true } },
} satisfies Record<string, Story>;

const playground = scenarios(examples, meta.args);
export const Playground = {
  name: 'Source editor',
  ...playground,
  argTypes: {
    ...playground.argTypes,
    field_defaultFrequency: { name: 'DefaultFrequency', control: 'radio', options: checkFrequency.options },
    field_active: { name: 'Active', control: 'radio', options: ['None', 'FlightAware', 'AeroDataBox'] },
  },
};
