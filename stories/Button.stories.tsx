import type { ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Plus, Trash2, X } from 'lucide-react';
import { fn } from 'storybook/test';
import { Button } from '@/components/Button';
import { scenarios } from './scenarios';

const icons = { plus: Plus, trash: Trash2, close: X };
type Example = {
  label: string;
  variant: NonNullable<ComponentProps<typeof Button>['variant']>;
  icon: keyof typeof icons | 'none';
  disabled: boolean;
  confirmed: boolean;
  onClick: () => void;
};

const meta = {
  title: 'Components/Shared/Button',
  parameters: { layout: 'centered' },
  args: { label: 'Cancel', variant: 'default', icon: 'none', disabled: false, confirmed: false, onClick: fn() },
  render: ({ label, variant, icon, ...props }) => {
    const Icon = icon === 'none' ? undefined : icons[icon];
    if (variant === 'icon') {
      const Glyph = Icon ?? X;
      return <Button {...props} variant="icon" aria-label={label}><Glyph size={18} aria-hidden /></Button>;
    }
    return <Button {...props} variant={variant}>{Icon && <Icon size={17} aria-hidden />}{label}</Button>;
  },
} satisfies Meta<Example>;
export default meta;

const examples = {
  Default: {},
  Primary: { args: { variant: 'primary', label: 'Add flight', icon: 'plus' } },
  Quiet: { args: { variant: 'quiet', label: 'Edit' } },
  Danger: { args: { variant: 'danger', label: 'Remove flight', icon: 'trash' } },
  Icon: { args: { variant: 'icon', label: 'Close', icon: 'close' } },
  Disabled: { args: { variant: 'primary', label: 'Save', disabled: true } },
  Confirmed: { args: { label: 'Saved', confirmed: true } },
} satisfies Record<string, StoryObj<typeof meta>>;

const playground = scenarios(examples, meta.args);
export const Playground = {
  name: 'Button',
  ...playground,
  argTypes: {
    ...playground.argTypes,
    field_variant: { name: 'Variant', control: 'select', options: ['default', 'primary', 'quiet', 'danger', 'icon'] },
    field_icon: { name: 'Icon', control: 'select', options: ['none', ...Object.keys(icons)] },
  },
};
