import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn, userEvent, within } from 'storybook/test';
import { ProfileEditor } from '@/components/ProfileEditor';
import { phone } from './scenes';
import { scenarios } from './scenarios';
import { traveler } from './store';

const meta = {
  title: 'Components/Settings/Profile editor', component: ProfileEditor,
  parameters: { layout: 'padded' },
  args: { ...traveler, disabled: false, save: fn(async () => true) },
  render: function Profile({ displayName, avatar, disabled, save }) {
    const [details, setDetails] = useState({ displayName, avatar });
    return (
      <div className="panel pref stack">
        <ProfileEditor {...details} disabled={disabled} save={async (changes) => {
          if (!await save(changes)) return false;
          setDetails({ ...details, ...changes });
          return true;
        }} />
      </div>
    );
  },
} satisfies Meta<typeof ProfileEditor>;
export default meta;
type Story = StoryObj<typeof meta>;

const examples = {
  Profile: {},
  Empty: { args: { displayName: '', avatar: '' } },
  Disabled: { args: { disabled: true } },
  UnsavedChanges: {
    globals: phone,
    async play({ canvasElement }) {
      const canvas = within(canvasElement);
      await userEvent.clear(canvas.getByRole('textbox'));
      await userEvent.type(canvas.getByRole('textbox'), 'Alex Rivera');
    },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Profile editor', ...scenarios(examples, meta.args) };
