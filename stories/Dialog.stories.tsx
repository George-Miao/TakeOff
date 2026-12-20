import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { userEvent, within } from 'storybook/test';
import { Button } from '@/components/Button';
import { Dialog, DialogPresence } from '@/components/Dialog';
import { NotesField } from '@/components/NotesField';
import { Entries } from '@/history/Entries';
import { actions, history } from './fixtures';
import { phone, visible } from './scenes';
import { scenarios } from './scenarios';

function Example({ open, nested, long, action, title, details, notes }: {
  open: boolean; nested: boolean; long: boolean; action: boolean; title: string; details: string; notes: string;
}) {
  const [visible, setVisible] = useState(open);
  const [editing, setEditing] = useState(nested);
  const close = () => { setEditing(false); setVisible(false); };
  const edit = <Button variant="quiet" onClick={() => setEditing(true)}>Edit notes</Button>;
  return (
    <>
      <Button variant="primary" onClick={() => setVisible(true)}>Open details</Button>
      <DialogPresence>
        {visible && (
          <Dialog title={title} close={close} titleAction={action && edit}>
            {long ? <Entries {...actions({ flights: history })} /> : (
              <div className="stack">
                <p>{details}</p>
                {!action && edit}
              </div>
            )}
            <DialogPresence>
              {editing && (
                <Dialog title="Edit notes" close={() => setEditing(false)}>
                  <NotesField defaultValue={notes} />
                </Dialog>
              )}
            </DialogPresence>
          </Dialog>
        )}
      </DialogPresence>
    </>
  );
}

const meta = {
  title: 'Components/Shared/Dialog', component: Example,
  subcomponents: { Dialog, DialogPresence },
  parameters: { layout: 'padded' },
  args: {
    open: true, nested: false, long: false, action: false, title: 'London to Paris',
    details: 'BA326 · 15 Jun 2026', notes: 'Collect baggage at terminal 2B.',
  },
} satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;

const examples = {
  Open: {},
  Closed: { args: { open: false } },
  TitleAction: { args: { action: true } },
  ScrollingContent: { args: { long: true, title: 'Flight history' } },
  PhoneDrawer: { globals: phone, args: { long: true, title: 'Flight history' } },
  Nested: { args: { nested: true } },
  CloseInnerOnly: {
    async play({ canvasElement }) {
      const body = within(canvasElement.ownerDocument.body);
      await userEvent.click(await body.findByRole('button', { name: 'Edit notes' }));
      const editor = await body.findByRole('dialog', { name: 'Edit notes' });
      await userEvent.click(within(editor).getByRole('button', { name: 'Close' }));
      await visible(await body.findByRole('dialog', { name: 'London to Paris' }));
    },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Dialog', ...scenarios(examples, meta.args) };
