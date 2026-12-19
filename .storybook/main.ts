import { resolve } from 'node:path';
import type { StorybookConfig } from '@storybook/react-vite';

const config: StorybookConfig = {
  framework: {
    name: '@storybook/react-vite',
    options: { builder: { viteConfigPath: resolve('.storybook/vite.config.ts') } },
  },
  stories: ['../stories/**/*.stories.tsx'],
  storySorts: [{
    method: 'alphabetical',
    order: [
      'Design Token', ['All tokens', 'Victor Mono', 'Martian Mono'],
      'Components', ['Shared', 'Flights', 'Editor', 'Maps', 'Logbook', 'Import', 'Sync'],
      'Views', ['Flights', 'Logbook', 'Settings', 'Sign in', 'Public profile', 'Dashboard'],
    ],
  }],
  features: { sidebarOnboardingChecklist: false },
  addons: ['@storybook/addon-a11y'],
  core: { disableTelemetry: true },
  managerHead: (head) => `${head}
    <link rel="icon" type="image/svg+xml" href="./mark.svg" />
    <style>.sidebar-container img[src="./mark.svg"] { width: 36px; height: 36px; }</style>`,
  // Serve the same resources as the app, never its index.html or offline worker.
  staticDirs: [
    '../public/mark.svg',
    { from: '../shared/data/LICENSE', to: '/airport-license.txt' },
    { from: '../node_modules/@fontsource-variable/inter/LICENSE', to: '/font-license.txt' },
    { from: '../node_modules/@fontsource-variable/space-grotesk/LICENSE', to: '/space-grotesk-license.txt' },
    { from: '../node_modules/@fontsource-variable/martian-mono/LICENSE', to: '/martian-mono-license.txt' },
    { from: '../node_modules/@fontsource-variable/victor-mono/LICENSE', to: '/victor-mono-license.txt' },
    { from: '../node_modules/soaring-symbols/LICENSE', to: '/airline-license.txt' },
    { from: '../node_modules/world-atlas/LICENSE', to: '/map-license.txt' },
  ],
};

export default config;
