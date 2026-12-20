import { CalendarDays } from 'lucide-react';
import { useState, type ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { Dropdown } from '@/components/Dropdown';
import { narrow, openDropdown } from './scenes';
import { scenarios } from './scenarios';

const outcomes = [
  { value: 'planned', label: 'Planned' },
  { value: 'review', label: 'Needs review', disabled: true },
  { value: 'flown', label: 'Arrived' },
  { value: 'skipped', label: 'Skipped' },
];

function Field({ value: initial, ...props }: Omit<ComponentProps<typeof Dropdown<string>>, 'onChange'>) {
  const [value, setValue] = useState(initial);
  return (
    <div className="field" style={{ maxWidth: 340 }}>
      <Dropdown {...props} value={value} onChange={setValue} />
    </div>
  );
}

const meta = {
  title: 'Components/Shared/Dropdown', component: Field,
  parameters: { layout: 'padded' },
  args: { label: 'Flight record', showLabel: true, items: outcomes, value: 'planned' },
} satisfies Meta<typeof Field>;
export default meta;
type Story = StoryObj<typeof meta>;

const Open: Story = {
  async play({ canvasElement }) { await openDropdown(canvasElement, 'Flight record'); },
};

const examples = {
  Closed: {},
  IconWithoutLabel: { args: { icon: <CalendarDays size={16} />, showLabel: false } },
  Open,
  Grouped: {
    args: {
      items: [
        { items: [{ value: 'all', label: 'All records' }] },
        { label: 'Upcoming', items: outcomes.slice(0, 2) },
        { label: 'Past flights', items: outcomes.slice(2) },
      ]
    }, play: Open.play,
  },
  LongMenu: {
    args: {
      value: '12', items: Array.from({ length: 40 }, (_, i) => ({ value: String(i), label: `BA${100 + i} · JFK to LHR · Monday, 15 June 2026` })),
    }, globals: narrow, play: Open.play,
  },
  SkipDisabled: {
    async play({ canvasElement }) {
      const button = within(canvasElement).getByRole('combobox');
      const list = await openDropdown(canvasElement, 'Flight record');
      const disabled = list.getByRole('option', { name: 'Needs review' });
      await expect(disabled).toHaveAttribute('aria-disabled', 'true');
      await userEvent.click(disabled);
      await expect(button).toHaveTextContent('Planned');
      await userEvent.click(list.getByRole('option', { name: 'Arrived' }));
      await expect(button).toHaveTextContent('Arrived');
    },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Dropdown', ...scenarios(examples, meta.args) };
