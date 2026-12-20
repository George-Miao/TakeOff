import type { Meta, StoryObj } from '@storybook/react-vite';
import { spyOn, userEvent, within } from 'storybook/test';
import { CopyField } from '@/components/CopyField';
import { narrow, visible } from './scenes';
import { scenarios } from './scenarios';

const meta = {
  title: 'Components/Shared/Copy field', component: CopyField,
  parameters: { layout: 'padded', session: {} },
  args: { label: 'MCP URL', value: 'https://takeoff.example.test/mcp' },
  render: (props) => <div className="panel stack"><CopyField {...props} /></div>,
} satisfies Meta<typeof CopyField>;
export default meta;
type Story = StoryObj<typeof meta>;

const examples = {
  URL: {},
  LongValue: {
    globals: narrow,
    args: { label: 'Bearer token', value: 'storybook_example_only_not_a_real_mcp_token_1' },
  },
  ClipboardBlocked: {
    async play({ canvasElement }) {
      spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
      const canvas = within(canvasElement);
      await userEvent.click(canvas.getByRole('button'));
      await visible(await canvas.findByRole('alert'));
    },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'Copy field', ...scenarios(examples, meta.args) };
