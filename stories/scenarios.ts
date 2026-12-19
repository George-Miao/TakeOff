import type { StoryContext, StoryObj } from '@storybook/react-vite';
import { storyNameFromExport } from 'storybook/internal/csf';

// Keep fixtures, callbacks and JSX in the preview. Only the scenario key goes in the URL.
export function scenarios(mapping: Record<string, object>) {
  const options = Object.keys(mapping);
  const labels = Object.fromEntries(Object.entries(mapping).map(([key, example]) => [
    key, 'name' in example ? example.name : storyNameFromExport(key),
  ]));
  return {
    args: { scenario: options[0] },
    argTypes: {
      scenario: { name: 'Scenario', options, mapping, control: { type: 'select', labels } },
    },
    parameters: { controls: { include: ['Scenario'] } },
    // Destructuring mount tells Storybook to remount and replay on control changes.
    async play({ mount, context }: StoryContext<{ scenario: StoryObj }>) {
      await mount();
      await context.args.scenario.play?.(context);
    },
  };
}
