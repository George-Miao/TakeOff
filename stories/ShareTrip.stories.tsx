import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn, userEvent, within } from 'storybook/test';
import { http } from 'msw';
import { Button } from '@/components/Button';
import { DialogPresence } from '@/components/Dialog';
import { ShareTrip } from '@/travel/ShareTrip';
import { connection, onward } from './fixtures';
import { failure } from './network';
import { phone, visible } from './scenes';
import { scenarios } from './scenarios';
import { pending } from './store';

const meta = {
  title: 'Components/Flights/Share trip', component: ShareTrip,
  parameters: { layout: 'padded', session: {} },
  args: { legs: connection, online: true, edit: fn(), close: fn() },
  render: function Sharing({ legs, online, edit, close }) {
    const [open, setOpen] = useState(true);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Share trip</Button>
        <DialogPresence>
          {open && legs.length > 0 && (
            <ShareTrip
              legs={legs} online={online}
              edit={() => { setOpen(false); edit(); }}
              close={() => { setOpen(false); close(); }}
            />
          )}
        </DialogPresence>
      </>
    );
  },
} satisfies Meta<typeof ShareTrip>;
export default meta;
type Story = StoryObj<typeof meta>;

const examples = {
  Connection: {},
  Direct: { args: { legs: [onward[0]] } },
  MultiCity: { args: { legs: onward }, globals: phone },
  Shared: {
    async play({ canvasElement }) {
      const body = within(canvasElement.ownerDocument.body);
      await userEvent.click(await body.findByRole('button', { name: 'Create link' }));
      await visible(await body.findByRole('textbox', { name: 'Trip link' }));
    },
  },
  Hidden: { args: { legs: connection.map((leg) => ({ ...leg, hidden: true })) } },
  Offline: { args: { online: false } },
  Checking: { parameters: { msw: { handlers: [http.post('/api/trip-link', pending)] } } },
  Unavailable: {
    parameters: { msw: { handlers: [http.post('/api/trip-link', () => failure('Could not load the link.'))] } },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Share trip', ...scenarios(examples, meta.args) };
