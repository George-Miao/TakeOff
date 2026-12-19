import type { Preview, StoryObj } from '@storybook/react-vite';
import { combineParameters, useGlobals } from 'storybook/preview-api';
import { useEffect } from 'react';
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

// Storybook runs beforeEach again on toolbar changes, but only tears down
// the device and fetch interceptor when the current render is aborted.
let activeRender: AbortSignal | undefined;

function useScenarioViewport(viewport: unknown) {
  const [globals, updateGlobals] = useGlobals();
  useEffect(() => {
    if (!viewport) return;
    const previous = globals.viewport;
    updateGlobals({ viewport });
    return () => updateGlobals({ viewport: previous });
  }, [viewport]);
}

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
  beforeEach(context) {
    if (activeRender === context.abortSignal) return;
    activeRender = context.abortSignal;
    const scenario: StoryObj | undefined = context.args.scenario;
    const parameters = combineParameters(context.parameters, scenario?.parameters);
    MockDate.set(now);
    resetSession(parameters.session);
    const restoreDevice = parameters.session && simulateDevice(parameters.session);
    const restoreNetwork = mockNetwork(parameters.msw?.handlers);
    return () => {
      activeRender = undefined;
      restoreNetwork();
      restoreDevice?.();
      MockDate.reset();
    };
  },
  decorators: [
    (Story, { id, parameters, args, originalStoryFn }) => {
      const { scenario, ...props } = args;
      useScenarioViewport(scenario?.globals?.viewport);

      const path = scenario?.parameters?.path ?? parameters.path ?? paths.flights;
      return (
        <MemoryRouter key={id} initialEntries={[path]}>
          <div id="root">
            {Story({ args: { ...props, ...scenario?.args }, originalStoryFn: scenario?.render ?? originalStoryFn })}
          </div>
        </MemoryRouter>
      );
    },
  ],
};

export default preview;
