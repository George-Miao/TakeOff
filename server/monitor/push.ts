import type { Database } from 'bun:sqlite';
import { ECDH } from 'node:crypto';
import webpush, { type PushSubscription, type VapidKeys } from 'web-push';
import { z } from 'zod';

// Only browser push services. Never let a registration select an arbitrary
// destination for an authenticated request from the host.
function acceptsEndpoint(endpoint: string) {
  const url = URL.parse(endpoint);
  if (
    !url ||
    url.href !== endpoint ||
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    url.hash
  )
    return false;
  if (/^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname)) {
    return url.pathname === '/w/' && /^\?token=[a-z0-9_+%=/.-]{16,}$/i.test(url.search);
  }
  if (url.search) return false;
  switch (url.hostname) {
    case 'web.push.apple.com':
      return /^\/[\w.=-]{16,}$/.test(url.pathname);
    case 'updates.push.services.mozilla.com':
      return /^\/wpush\/v[12]\/[\w.=-]{16,}$/.test(url.pathname);
    case 'fcm.googleapis.com':
      return /^\/(?:fcm\/send|wp)\/[\w.:=-]{16,}$/.test(url.pathname);
    default:
      return false;
  }
}

export const registration = z.object({
  endpoint: z.string().max(4096).refine(acceptsEndpoint),
  expirationTime: z.number().int().nullable().optional(),
  keys: z.object({
    auth: z.string().regex(/^[\w-]{22}(?:==)?$/),
    p256dh: z
      .string()
      .regex(/^[\w-]{87}=?$/)
      .refine((encoded) => {
        const point = Buffer.from(encoded, 'base64url');
        if (point.length !== 65 || point[0] !== 4) return false;
        try {
          ECDH.convertKey(point, 'prime256v1');
          return true;
        } catch {
          return false;
        }
      }),
  }),
});

type Device = { endpoint: string; p256dh: string; auth: string };

export function createPush(db: Database, publicUrl?: string) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS monitor_vapid (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1), publicKey TEXT NOT NULL, privateKey TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS monitor_devices (
      endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, expires INTEGER
    );
  `);
  let keys = db.query<VapidKeys, []>('SELECT publicKey, privateKey FROM monitor_vapid').get();
  if (!keys) {
    keys = webpush.generateVAPIDKeys();
    db.run('INSERT INTO monitor_vapid VALUES (1, ?, ?)', [keys.publicKey, keys.privateKey]);
  }
  const contact = z.email().safeParse(process.env.CONTACT_EMAIL);
  const subject = contact.success ? `mailto:${contact.data}` : publicUrl;
  const vapidDetails = subject ? { subject, ...keys } : undefined;
  const devices = db.query<Device, []>('SELECT endpoint, p256dh, auth FROM monitor_devices');
  const expire = db.query('DELETE FROM monitor_devices WHERE expires <= ?');
  const save = db.query('INSERT OR REPLACE INTO monitor_devices VALUES (?, ?, ?, ?)');
  const remove = db.query('DELETE FROM monitor_devices WHERE endpoint = ?');
  const revoke = db.query('DELETE FROM monitor_devices WHERE endpoint = ? AND auth = ?');
  let failedAt = 0;

  function subscribe(input: unknown) {
    const result = registration.safeParse(input);
    if (!result.success) throw new Error('Invalid push subscription.');
    if (!vapidDetails) throw new Error('Set an HTTPS public URL or contact email to send notifications.');
    const { endpoint, keys, expirationTime } = result.data;
    if (expirationTime != null && expirationTime <= Date.now()) throw new Error('Push subscription expired.');
    save.run(endpoint, keys.p256dh, keys.auth, expirationTime ?? null);
  }

  async function send(subscription: PushSubscription, payload: string) {
    try {
      await webpush.sendNotification(subscription, payload, {
        vapidDetails,
        TTL: 600,
        timeout: 6000,
        urgency: 'high',
      });
    } catch (error) {
      const status = error instanceof webpush.WebPushError ? error.statusCode : undefined;
      if (status === 404 || status === 410) revoke.run(subscription.endpoint, subscription.keys.auth);
      else failedAt = Date.now();
    }
  }

  function notify(flightId: string, uncertain: boolean) {
    if (!vapidDetails) return;
    expire.run(Date.now());
    const payload = JSON.stringify({
      title: 'TakeOff',
      body: uncertain ? 'Open the app to review an unconfirmed update.' : 'Open the app to review an update.',
      flightId,
      tag: `flight-${flightId}`,
    });
    // Webhook acknowledgement must not wait on external push services.
    for (const { endpoint, auth, p256dh } of devices.all())
      void send({ endpoint, keys: { auth, p256dh } }, payload);
  }

  return {
    publicKey: vapidDetails ? keys.publicKey : '',
    subscribe,
    unsubscribe(endpoint: string) {
      remove.run(endpoint);
    },
    notify,
    get interrupted() {
      return failedAt > Date.now() - 30 * 60_000;
    },
  };
}
