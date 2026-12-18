import { fn } from 'storybook/test';
import type { Scenario } from './store';

// Keep TakeOff's worker, permission prompts and clipboard local to the story.
export function simulateDevice(scenario: Scenario) {
  const restore: (() => void)[] = [];
  function replace(target: object, key: string, value: unknown) {
    const original = Object.getOwnPropertyDescriptor(target, key);
    restore.push(() => {
      if (original) Object.defineProperty(target, key, original);
      else Reflect.deleteProperty(target, key);
    });
    Object.defineProperty(target, key, { configurable: true, value });
  }

  replace(navigator, 'onLine', scenario.online !== false);
  if (scenario.secure === false) replace(window, 'isSecureContext', false);
  replace(navigator, 'clipboard', { writeText: fn(async () => { }) });
  if (navigator.storage) replace(navigator.storage, 'persist', async () => false);
  if (scenario.push === 'unavailable') {
    const original = Object.getOwnPropertyDescriptor(window, 'PushManager');
    if (original) {
      Reflect.deleteProperty(window, 'PushManager');
      restore.push(() => Object.defineProperty(window, 'PushManager', original));
    }
  } else {
    if (!('PushManager' in window)) replace(window, 'PushManager', class { });
    replace(window, 'Notification', { requestPermission: async () => scenario.push === 'denied' ? 'denied' : 'granted' });
  }

  let subscribed = scenario.push === 'subscribed';
  const subscription = {
    endpoint: 'https://push.example.test/demo',
    async unsubscribe() { subscribed = false; return true; },
  };
  const registration = {
    pushManager: {
      async subscribe() { subscribed = true; return subscription; },
      async getSubscription() {
        if (scenario.push === 'error') throw new Error('Push service unavailable.');
        return subscribed ? subscription : null;
      },
    },
  };
  replace(navigator, 'serviceWorker', Object.assign(new EventTarget(), {
    ready: Promise.resolve(registration),
    async register() {
      if (scenario.worker === false) throw new Error('Offline worker is unavailable.');
      return registration;
    },
    getRegistration: async () => registration,
  }));
  return () => { for (const undo of restore) undo(); };
}
