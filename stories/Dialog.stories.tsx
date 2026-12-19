import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { userEvent, within } from 'storybook/test';
import { Dialog, DialogPresence } from '@/components/Dialog';
import { NotesField } from '@/components/NotesField';
import { Entries } from '@/history/Entries';
import { actions, history } from './fixtures';
import { phone, visible } from './scenes';
import { scenarios } from './scenarios';

function Example({ open, nested, long, action }: { open: boolean; nested?: boolean; long?: boolean; action?: boolean }) {
  const [visible, setVisible] = useState(open);
  const [editing, setEditing] = useState(nested);
  const close = () => { setEditing(false); setVisible(false); };
  const edit = <button type="button" className="btn quiet" onClick={() => setEditing(true)}>Edit notes</button>;
  return (
    <>
      <button className="btn primary" onClick={() => setVisible(true)}>Open details</button>
      <DialogPresence>
        {visible && (
          <Dialog title={long ? 'Flight history' : 'London to Paris'} close={close} titleAction={action && edit}>
            {long ? <Entries {...actions({ flights: history })} /> : (
              <div className="stack">
                <p>BA326 · 15 Jun 2026</p>
                {!action && edit}
              </div>
            )}
            <DialogPresence>
              {editing && (
                <Dialog title="Edit notes" close={() => setEditing(false)}>
                  <NotesField defaultValue="Collect baggage at terminal 2B." />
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
  parameters: { layout: 'padded' }, args: { open: true },
} satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;

const examples = {
  Open: {},
  Closed: { args: { open: false } },
  TitleAction: { args: { action: true } },
  ScrollingContent: { args: { long: true } },
  PhoneDrawer: { globals: phone, args: { long: true } },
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

export const Playground = { name: 'Dialog', ...scenarios(examples) };
