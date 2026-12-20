import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import { http } from 'msw';
import { McpSettings } from '@/components/McpSettings';
import { failure } from './network';
import { narrow, visible } from './scenes';
import { scenarios } from './scenarios';
import { pending } from './store';

const meta = {
  title: 'Components/Settings/MCP settings', component: McpSettings,
  parameters: { layout: 'padded', session: {} },
  args: { online: true },
} satisfies Meta<typeof McpSettings>;
export default meta;
type Story = StoryObj<typeof meta>;

function issue(...actions: string[]): Story['play'] {
  return async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const name of ['Generate token', ...actions]) {
      await userEvent.click(await canvas.findByRole('button', { name }));
    }
    await visible(await canvas.findByText('Active'));
  };
}

const examples = {
  Unissued: {},
  Generated: { globals: narrow, play: issue() },
  Active: { play: issue('Dismiss token') },
  ConfirmRotation: { play: issue('Dismiss token', 'Rotate token') },
  ConfirmRevocation: { play: issue('Dismiss token', 'Revoke token') },
  Offline: { args: { online: false } },
  Checking: { parameters: { msw: { handlers: [http.get('/api/mcp/token', pending)] } } },
  Unavailable: {
    parameters: { msw: { handlers: [http.get('/api/mcp/token', () => failure('Could not check MCP access.'))] } },
  },
} satisfies Record<string, Story>;

export const Playground = { name: 'MCP settings', ...scenarios(examples, meta.args) };
