import { useState } from 'react';
import type { Meta } from '@storybook/react-vite';
import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { scenarios } from './scenarios';

const meta = {
  title: 'Components/Shared/Banner', component: Banner,
  parameters: { layout: 'padded' },
  args: { message: 'Flight updates may be limited.', error: false },
  render: function Preview({ message, error }) {
    const [visible, setVisible] = useState(true);
    return (
      <div className="stack">
        <Banner message={visible ? message : undefined} error={error} />
        <Button onClick={() => setVisible(!visible)}>{visible ? 'Hide banner' : 'Show banner'}</Button>
      </div>
    );
  },
} satisfies Meta<typeof Banner>;
export default meta;

export const Playground = { name: 'Banner', ...scenarios({
  Warning: {},
  Error: { args: { message: 'Sync failed. Try again later.', error: true } },
}, meta.args) };
