import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { Period } from '@/history/Period';
import { openDropdown, phone } from './scenes';
import { scenarios } from './scenarios';

const meta = {
  title: 'Components/Logbook/Period', component: Period,
  parameters: { panel: 'full' },
  args: { years: ['2027', '2026', '2025', '2024', '2023'], value: 'all', onChange: fn() },
  render: function Example({ years, value, onChange }) {
    const [year, changeYear] = useState(value);
    return (
      <div className="lb-tools" style={{ padding: 'var(--space-400)', background: 'var(--surface-sky)', color: 'var(--color-text-inverse)' }}>
        <Period years={years} value={year} onChange={(next) => { changeYear(next); onChange(next); }} />
      </div>
    );
  },
} satisfies Meta<typeof Period>;
export default meta;
type Story = StoryObj<typeof meta>;

const Open: Story = {
  async play({ canvasElement }) { await openDropdown(canvasElement, 'Statistics period'); },
};

const examples = {
  Lifetime: {},
  OneYear: { args: { value: '2025' } },
  Open,
  Decades: {
    args: { years: Array.from({ length: 40 }, (_, i) => String(2026 - i)), value: '1999' },
    globals: phone, play: Open.play,
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Period', ...scenarios(examples, meta.args) };
