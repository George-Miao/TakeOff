import type { StoryContext, StoryObj } from '@storybook/react-vite';
import { storyNameFromExport } from 'storybook/internal/csf';
import { componentControls } from './controls';

export function scenarios(mapping: Record<string, object>, defaults?: object) {
  const controls = defaults && componentControls(defaults, mapping);
  const options = Object.keys(mapping);
  const labels = Object.fromEntries(Object.entries(mapping).map(([key, example]) => [
    key, 'name' in example ? example.name : storyNameFromExport(key),
  ]));
  return {
    args: { scenario: options[0], ...controls?.preset(options[0]) },
    argTypes: {
      scenario: { name: 'Scenario', options, mapping, control: { type: 'select', labels } },
      ...controls?.types,
    },
    parameters: {
      controls: { include: ['Scenario', ...(controls?.names ?? [])] },
      componentControls: controls,
    },
    // Only views need a full Storybook teardown on every change. Component
    // controls can emit many edits before a single teardown finishes.
    play: controls
      ? async (context: StoryContext<{ scenario: StoryObj }>) => context.args.scenario.play?.(context)
      : async ({ mount, context }: StoryContext<{ scenario: StoryObj }>) => {
        await mount();
        await context.args.scenario.play?.(context);
      },
  };
}
