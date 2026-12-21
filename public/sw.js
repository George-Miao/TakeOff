import { isOwnerPage, paths } from '../shared/navigation';
import { currentAccount } from '../client/utils/device';

// CACHE and ASSETS are generated from the final build contents.
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
  // Retire the unscoped worker even if an old dashboard is still open.
  if (self.development || self.registration.active) event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      let upgraded = false;
      for (const key of await caches.keys()) {
        if (key === CACHE || !(key.startsWith('TakeOff-') || key.startsWith('take-off-'))) continue;
        await caches.delete(key);
        upgraded = true;
      }
      if (self.development || (upgraded && !(await currentAccount()))) {
        // An old shell could otherwise show an unscoped snapshot on refresh.
        // Navigations need activation to finish before they can load.
        const tabs = await self.clients.matchAll({ type: 'window' });
        for (const tab of tabs) {
          if (isOwnerPage(new URL(tab.url).pathname)) void tab.navigate(tab.url);
        }
      }
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  const asset = isOwnerPage(url.pathname) ? '/index.html' : url.pathname;
  // Never intercept API calls or public profile navigations.
  if (!ASSETS.includes(asset)) return;
  if (self.development) {
    // The startup build is an offline fallback, not the live browser bundle.
    event.respondWith(fetch(req).catch(() => caches.match(asset, { cacheName: CACHE })));
    return;
  }
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      return (await cache.match(asset)) ?? fetch(req);
    })(),
  );
});
// A subscription and even a flight ID can outlive the session that created
// them. Require both the unlocked device and the live session, also on click.
async function authorized(data) {
  if (typeof data?.account !== 'string' || !data.account || typeof data.flightId !== 'string' || !data.flightId) return false;
  if (await currentAccount() !== data.account) return false;
  const response = await fetch('/api/session', {
    cache: 'no-store',
    headers: { 'X-TakeOff-Account': data.account },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined);
  return response?.ok && (await response.json()).account === data.account && await currentAccount() === data.account;
}

self.addEventListener('push', (event) => {
  let data;
  try {
    data = event.data?.json();
  } catch {
    return;
  }
  event.waitUntil((async () => {
    if (!(await authorized(data))) return;
    const { account, flightId } = data;
    const tag = `flight-${account}-${flightId}`;
    await self.registration.showNotification(data.title ?? 'TakeOff', {
      body: data.body ?? 'Your flight information changed.',
      icon: '/icon-192.png',
      tag,
      data: { account, flightId },
    });
    if (await currentAccount() !== account) {
      for (const notification of await self.registration.getNotifications({ tag })) notification.close();
    }
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data;
  event.waitUntil((async () => {
    if (!(await authorized(data))) return;
    // Do not focus an arbitrary tab or open an unqualified flight URL. The
    // new document rechecks the account before resolving this private route.
    const target = new URLSearchParams({ account: data.account, flight: data.flightId });
    await self.clients.openWindow(`${paths.flights}?notification#${target}`);
  })());
});
