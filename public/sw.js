import { flightPath, isOwnerPage } from '../shared/navigation';

// CACHE and ASSETS are generated from the final build contents.
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
  if (self.development) event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key !== CACHE && (key.startsWith('TakeOff-') || key.startsWith('take-off-'))) await caches.delete(key);
      }
      if (self.development) {
        // Hand off cache-first tabs to HMR. Their navigations need activation to finish.
        const tabs = await self.clients.matchAll({ type: 'window' });
        for (const tab of tabs) void tab.navigate(tab.url);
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
self.addEventListener('push', (event) => {
  let data;
  try {
    data = event.data?.json();
  } catch {
    data = null;
  }
  event.waitUntil(
    self.registration.showNotification(data?.title ?? 'TakeOff', {
      body: data?.body ?? 'Your flight information changed.',
      icon: '/icon-192.png',
      tag: data?.tag,
      data: { flightId: data?.flightId },
    }),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const id = event.notification.data?.flightId;
      for (const page of await self.clients.matchAll({ type: 'window' })) {
        if (!isOwnerPage(new URL(page.url).pathname)) continue;
        page.postMessage({ type: 'flight', id });
        await page.focus();
        return;
      }
      await self.clients.openWindow(flightPath(id));
    })(),
  );
});
