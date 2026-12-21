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

export const tripPushRequest = z.strictObject({
  token: z.string(),
  action: z.enum(['subscribe', 'unsubscribe', 'status']),
  subscription: registration,
});

type Device = { endpoint: string; p256dh: string; auth: string };

export function initPush(db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS monitor_vapid (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1), publicKey TEXT NOT NULL, privateKey TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS monitor_devices (
      account TEXT NOT NULL, endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, expires INTEGER
    );
    CREATE INDEX IF NOT EXISTS monitor_devices_by_account ON monitor_devices(account, expires);
    CREATE TABLE IF NOT EXISTS trip_devices (
      account TEXT NOT NULL, token TEXT NOT NULL REFERENCES trip_links(token) ON DELETE CASCADE,
      endpoint TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, expires INTEGER NOT NULL,
      PRIMARY KEY (token, endpoint)
    ) WITHOUT ROWID;
  `);
}

export function createPush(db: Database, account: string, publicUrl?: string, email?: string) {
  initPush(db);
  let keys = db.query<VapidKeys, []>('SELECT publicKey, privateKey FROM monitor_vapid').get();
  if (!keys) {
    keys = webpush.generateVAPIDKeys();
    db.run('INSERT INTO monitor_vapid VALUES (1, ?, ?)', [keys.publicKey, keys.privateKey]);
  }
  const contact = z.email().safeParse(email);
  const subject = contact.success ? `mailto:${contact.data}` : publicUrl;
  const vapidDetails = subject ? { subject, ...keys } : undefined;
  const devices = db.query<Device, [string]>('SELECT endpoint, p256dh, auth FROM monitor_devices WHERE account = ?');
  const expire = db.query('DELETE FROM monitor_devices WHERE account = ? AND expires <= ?');
  // A browser can switch accounts, but the endpoint alone is not proof of
  // ownership. A subscription has only one private recipient at a time.
  const save = db.query(`
    INSERT INTO monitor_devices VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET account = excluded.account, expires = excluded.expires
    WHERE auth = excluded.auth AND p256dh = excluded.p256dh
  `);
  const remove = db.query('DELETE FROM monitor_devices WHERE account = ? AND endpoint = ?');
  const revoke = db.query('DELETE FROM monitor_devices WHERE account = ? AND endpoint = ? AND auth = ? AND p256dh = ?');
  const followers = db.query<Device, [string, string]>(
    'SELECT endpoint, p256dh, auth FROM trip_devices WHERE account = ? AND token = ?',
  );
  const visitor = 'account = ? AND token = ? AND endpoint = ? AND auth = ? AND p256dh = ?';
  const following = db.query(`SELECT 1 FROM trip_devices WHERE ${visitor}`);
  const unfollow = db.query(`DELETE FROM trip_devices WHERE ${visitor}`);
  const expireTrips = db.query('DELETE FROM trip_devices WHERE account = ? AND token = ? AND expires <= ?');
  const count = db.query<{ total: number }, [string, string]>(
    'SELECT count(*) AS total FROM trip_devices WHERE account = ? AND token = ?',
  );
  let failedAt = 0;

  function subscribe(input: unknown) {
    const result = registration.safeParse(input);
    if (!result.success) throw new Error('Invalid push subscription.');
    if (!vapidDetails) throw new Error('Set an HTTPS public URL or contact email to send notifications.');
    const { endpoint, keys, expirationTime } = result.data;
    if (expirationTime != null && expirationTime <= Date.now()) throw new Error('Push subscription expired.');
    if (!save.run(account, endpoint, keys.p256dh, keys.auth, expirationTime ?? null).changes)
      throw new Error('Invalid push subscription.');
  }

  const changeTrip = db.transaction(({ token, action, subscription }: z.infer<typeof tripPushRequest>, until: number) => {
    const { endpoint, keys: { p256dh, auth }, expirationTime } = subscription;
    const now = Date.now();
    expireTrips.run(account, token, now);
    if (action === 'unsubscribe') {
      unfollow.run(account, token, endpoint, auth, p256dh);
      return false;
    }
    const active = !!following.get(account, token, endpoint, auth, p256dh);
    if (action === 'status') return active;
    // Bound anonymous fanout even if a link is posted publicly.
    const expires = Math.min(expirationTime ?? Infinity, until);
    if (!vapidDetails || expires <= now || (!active && count.get(account, token)!.total >= 64)) return;
    const follow = db.query(`
      INSERT INTO trip_devices SELECT account, token, ?, ?, ?, ? FROM trip_links WHERE account = ? AND token = ?
      ON CONFLICT(token, endpoint) DO UPDATE SET expires = excluded.expires
      WHERE account = excluded.account AND auth = excluded.auth AND p256dh = excluded.p256dh
    `);
    return follow.run(endpoint, p256dh, auth, expires, account, token).changes ? true : undefined;
  });

  async function send(subscription: PushSubscription, payload: string, token?: string) {
    try {
      await webpush.sendNotification(subscription, payload, {
        vapidDetails,
        TTL: 600,
        timeout: 6000,
        urgency: 'high',
      });
    } catch (error) {
      const status = error instanceof webpush.WebPushError ? error.statusCode : undefined;
      if (status === 404 || status === 410) {
        const { endpoint, keys: { auth, p256dh } } = subscription;
        if (token) unfollow.run(account, token, endpoint, auth, p256dh);
        else revoke.run(account, endpoint, auth, p256dh);
      } else if (!token) failedAt = Date.now();
    }
  }

  function notify(flightId: string, uncertain: boolean) {
    if (!vapidDetails) return;
    expire.run(account, Date.now());
    const payload = JSON.stringify({
      account,
      title: 'TakeOff',
      body: uncertain ? 'Open the app to review an unconfirmed update.' : 'Open the app to review an update.',
      flightId,
      tag: `flight-${account}-${flightId}`,
    });
    // Webhook acknowledgement must not wait on external push services.
    for (const { endpoint, auth, p256dh } of devices.all(account))
      void send({ endpoint, keys: { auth, p256dh } }, payload);
  }

  function notifyTrip(token: string) {
    if (!vapidDetails) return;
    expireTrips.run(account, token, Date.now());
    const payload = JSON.stringify({ token });
    for (const { endpoint, auth, p256dh } of followers.all(account, token))
      void send({ endpoint, keys: { auth, p256dh } }, payload, token);
  }

  const publicKey = vapidDetails ? keys.publicKey : '';
  return {
    publicKey,
    tripPush: { publicKey, change: changeTrip.immediate },
    notifyTrip,
    subscribe,
    unsubscribe(endpoint: string) {
      remove.run(account, endpoint);
    },
    notify,
    get interrupted() {
      return failedAt > Date.now() - 30 * 60_000;
    },
  };
}
