import type { Preview, StoryObj } from '@storybook/react-vite';
import { addons, combineParameters, useArgs, useGlobals } from 'storybook/preview-api';
import { FORCE_REMOUNT } from 'storybook/internal/core-events';
import { useEffect, useRef } from 'react';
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
import { useSplitView } from '@/hooks/useSplitView';
import './panel.css';
import { now } from '../stories/fixtures';
import { mockNetwork } from '../stories/network';
import { resetSession } from '../stories/store';
import { simulateDevice } from '../stories/browser';

// Storybook runs beforeEach again on toolbar changes, but only tears down
// the device and fetch interceptor when the current render is aborted.
let activeRender: AbortSignal | undefined;

function PanelRoot({ panel, children }: { panel: 'full' | 'inset'; children: React.ReactNode }) {
  const split = useSplitView();
  return <div id="root" data-panel={panel} data-split={split}>{children}</div>;
}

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
    (Story, { id, parameters, args, unmappedArgs, originalStoryFn }) => {
      const { scenario, ...props } = args;
      const [, updateArgs] = useArgs();
      const controls = parameters.componentControls;
      const key = unmappedArgs.scenario;
      useEffect(() => {
        if (controls && props.presetKey !== key) updateArgs(controls.preset(key));
      }, [controls, key, props.presetKey]);
      const resolved = controls?.resolve(key, props);
      const data = resolved?.props ?? { ...props, ...scenario?.args };
      const revision = resolved?.revision;
      const previous = useRef({ revision, scenario });
      useEffect(() => {
        const last = previous.current;
        if (last.revision === revision) return;
        previous.current = { revision, scenario };
        // Replay scripted interactions and reset scenario-specific network
        // handlers after the user finishes typing, not on every keystroke.
        if (!scenario.play && !scenario.parameters && !last.scenario?.parameters && !parameters.msw && !parameters.session) return;
        const timer = setTimeout(() => {
          addons.getChannel().emit(FORCE_REMOUNT, { storyId: id });
        }, 250);
        return () => clearTimeout(timer);
      }, [id, revision]);
      useScenarioViewport(scenario?.globals?.viewport);

      const path = scenario?.parameters?.path ?? parameters.path ?? data.page ?? paths.flights;
      const story = Story({ args: data, originalStoryFn: scenario?.render ?? originalStoryFn });
      return (
        <MemoryRouter key={revision ?? id} initialEntries={[path]}>
          {parameters.panel
            ? <PanelRoot panel={parameters.panel}>{story}</PanelRoot>
            : <div id="root">{story}</div>}
        </MemoryRouter>
      );
    },
  ],
};

export default preview;
