import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent } from 'storybook/test';
import { ProfileHandle } from '@/components/ProfileHandle';
import { api, RequestError } from '@/utils/api';
import { narrow } from './scenes';
import { scenarios } from './scenarios';
import { pending } from './store';

const meta = {
  title: 'Components/Settings/Profile handle', component: ProfileHandle,
  parameters: { layout: 'padded' },
  args: { disabled: false, save: (handle: string) => api<void>('/api/settings', { handle }) },
  render: function Preview(props) {
    const [handle, setHandle] = useState(props.handle);
    return (
      <section className="panel pref" style={{ maxWidth: 460 }}>
        <ProfileHandle {...props} handle={handle} save={async (next) => {
          await props.save(next);
          setHandle(next);
        }} />
      </section>
    );
  },
} satisfies Meta<typeof ProfileHandle>;
export default meta;
type Story = StoryObj<typeof meta>;

const examples = {
  Private: {},
  Reserved: { args: { handle: 'northbound' } },
  Rename: {
    globals: narrow, args: { handle: 'northbound' },
    async play({ canvas }) {
      await userEvent.type(canvas.getByRole('textbox'), '-east');
    },
  },
  Saving: {
    args: { save: pending },
    async play({ canvas }) {
      await userEvent.type(canvas.getByRole('textbox'), 'northbound{Enter}');
    },
  },
  Invalid: {
    async play({ canvas }) {
      const field = canvas.getByRole('textbox');
      await userEvent.type(field, 'logbook{Enter}');
      await expect(field).toBeInvalid();
    },
  },
  Taken: {
    args: { save: async () => { throw new RequestError('This handle is already taken.', 409); } },
    async play({ canvas }) {
      await userEvent.type(canvas.getByRole('textbox'), 'northbound{Enter}');
      await expect(await canvas.findByRole('alert')).toHaveTextContent('already taken');
    },
  },
  Offline: { args: { handle: 'northbound', disabled: true } },
} satisfies Record<string, Story>;

export const Playground = { name: 'Profile handle', ...scenarios(examples, meta.args) };
