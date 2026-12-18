import type { Preview } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router';
import MockDate from 'mockdate';
import { paths } from '@shared/navigation';
import '@/styles/base.css';
import '@/components/dropdown.css';
import '@/travel/itinerary.css';
import '@/travel/flights.css';
import '@/travel/editor.css';
import '@/history/logbook.css';
import '@/import/import.css';
import { now } from '../stories/fixtures';
import { mockNetwork } from '../stories/network';
import { resetSession } from '../stories/store';
import { simulateDevice } from '../stories/browser';

const preview: Preview = {
  parameters: {
    layout: 'fullscreen',
    htmlLang: 'en',
    viewport: {
      options: {
        narrow: { name: 'Small phone', type: 'mobile', styles: { width: '320px', height: '690px' } },
        phone: { name: 'Phone', type: 'mobile', styles: { width: '390px', height: '844px' } },
        tablet: { name: 'Tablet', type: 'tablet', styles: { width: '768px', height: '1024px' } },
        desktop: { name: 'Desktop', type: 'desktop', styles: { width: '1440px', height: '960px' } },
      },
    },
  },
  beforeEach({ parameters }) {
    MockDate.set(now);
    resetSession(parameters.session);
    const restoreDevice = parameters.session && simulateDevice(parameters.session);
    const restoreNetwork = mockNetwork(parameters.msw?.handlers);
    return () => {
      restoreNetwork();
      restoreDevice?.();
      MockDate.reset();
    };
  },
  decorators: [
    (Story, { id, parameters }) => (
      <MemoryRouter key={id} initialEntries={[parameters.path ?? paths.flights]}>
        <div id="root"><Story /></div>
      </MemoryRouter>
    ),
  ],
};

export default preview;
