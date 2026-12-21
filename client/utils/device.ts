import { openDB, type IDBPDatabase } from 'idb';
import type { Overview } from '@shared/http';

export const mockPreview = globalThis.document?.documentElement.hasAttribute('data-mock') ?? false;
let instance: Promise<IDBPDatabase> | undefined;
function device() {
  const name = mockPreview ? 'take-off-mock-device' : 'take-off-device';
  return (instance ??= openDB(name, 1, {
    upgrade(db) {
      db.createObjectStore('state');
    },
  }));
}

export async function currentAccount(): Promise<string | undefined> {
  return (await device()).get('state', 'current');
}

export async function readDevice(): Promise<Overview | undefined> {
  const tx = (await device()).transaction('state');
  const account = await tx.store.get('current');
  if (!account) return;
  const data: Overview | undefined = await tx.store.get(account);
  if (!data || data.account !== account) return;
  const now = Date.now();
  for (const [id, observations] of Object.entries(data.reports)) {
    const valid = observations.filter((r) => Date.parse(r.validUntil) > now);
    if (valid.length === observations.length) continue;
    if (valid.length) data.reports[id] = valid;
    else delete data.reports[id];
  }
  return data;
}

function invalidate(account: string, reason: 'switch' | 'logout') {
  const channel = new BroadcastChannel(`take-off-owner:${account}`);
  channel.postMessage(reason);
  channel.close();
}

async function dismissNotifications() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const registration = await navigator.serviceWorker?.getRegistration('/');
  if (!registration?.getNotifications) return;
  const notifications = await registration.getNotifications();
  if (!notifications.length) return;
  const current = await currentAccount();
  for (const notification of notifications) {
    if (!current || notification.data?.account !== current) notification.close();
  }
}

// Only an authenticated bootstrap can change the offline account. A late
// settings response or a sync started before sign-out cannot recreate it.
export async function saveDevice(data: Overview, activate?: { previous?: string }): Promise<void> {
  const db = await device();
  if (activate) {
    const tx = db.transaction('state', 'readwrite', { durability: 'strict' });
    const previous: string | undefined = await tx.store.get('current');
    if (previous !== data.account && previous !== activate.previous) {
      throw new Error('This device changed accounts. Reload to open your logbook.');
    }
    // Commit the switch before the larger snapshot. A full disk must not
    // unlock the last user's logbook if the new snapshot exceeds quota.
    await Promise.all([
      previous !== data.account && tx.store.put(data.account, 'current'),
      data.legacy && tx.store.delete('overview'),
      tx.done,
    ]);
    if (previous !== data.account) {
      if (previous) invalidate(previous, 'switch');
      await dismissNotifications();
    }
  }
  const reports: Overview['reports'] = {};
  const now = Date.now();
  for (const [id, list] of Object.entries(data.reports)) {
    const permitted = list.filter(
      (r) => r.source !== 'ODPT' && r.source !== 'VariFlight' && Date.parse(r.validUntil) > now,
    );
    if (permitted.length) reports[id] = permitted;
  }
  const tx = db.transaction('state', 'readwrite', { durability: 'strict' });
  if (await tx.store.get('current') !== data.account) {
    throw new Error('This device changed accounts. Reload to open your logbook.');
  }
  await Promise.all([tx.store.put({ ...data, reports }, data.account), tx.done]);
}

export async function forgetDevice(account: string): Promise<void> {
  const tx = (await device()).transaction('state', 'readwrite', { durability: 'strict' });
  const current = await tx.store.get('current');
  await Promise.all([tx.store.delete(account), current === account && tx.store.delete('current'), tx.done]);
  invalidate(account, 'logout');
  if (current === account) await dismissNotifications();
}
