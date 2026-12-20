import { paths, tripSlugPattern } from '../shared/navigation';

// This registration controls only /trip/. It never installs the owner offline shell.
self.addEventListener('push', (event) => {
  const token = event.data?.json()?.token;
  if (typeof token !== 'string' || !tripSlugPattern.test(token)) return;
  event.waitUntil(self.registration.showNotification('TakeOff', {
    body: 'A shared trip has an update.',
    icon: '/icon-192.png',
    tag: `trip-${token}`,
    data: { token },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const token = event.notification.data?.token;
  if (typeof token !== 'string' || !tripSlugPattern.test(token)) return;
  const path = `${paths.trip}/${token}`;
  event.waitUntil((async () => {
    const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = pages.find((page) => new URL(page.url).pathname === path);
    if (existing) await existing.focus();
    else await self.clients.openWindow(path);
  })());
});
