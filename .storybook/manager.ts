import { addons } from 'storybook/manager-api';
import { create } from 'storybook/theming';

addons.setConfig({
  theme: create({
    base: 'light',
    brandTitle: 'TakeOff',
    brandUrl: './',
    brandTarget: '_self',
    colorPrimary: '#304e8e',
    colorSecondary: '#115ebc',
  }),
  sidebar: { collapsedRoots: ['flights', 'tracking', 'logbook', 'forms', 'import', 'components'] },
  selectedPanel: 'storybook/a11y/panel',
});
