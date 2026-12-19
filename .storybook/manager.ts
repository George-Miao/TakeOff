import { addons } from 'storybook/manager-api';
import { create } from 'storybook/theming';

addons.setConfig({
  theme: create({
    base: 'light',
    brandTitle: 'TakeOff',
    brandImage: './mark.svg',
    brandUrl: './',
    brandTarget: '_self',
    colorPrimary: '#304e8e',
    colorSecondary: '#115ebc',
  }),
  selectedPanel: 'addon-controls',
});
