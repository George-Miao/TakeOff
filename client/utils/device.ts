import { openDB, type IDBPDatabase } from 'idb';
import type { Overview } from '@shared/http';
import { defaults } from '@shared/model';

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

export async function readDevice(): Promise<Overview | undefined> {
  const db = await device();
  const data: Overview | undefined = await db.get('state', 'overview');
  if (!data) return;
  let changed = data.settings.checkFrequency === undefined;
  data.settings.checkFrequency ??= defaults.checkFrequency;
  const now = Date.now();
  for (const [id, observations] of Object.entries(data.reports)) {
    const valid = observations.filter((r) => Date.parse(r.validUntil) > now);
    if (valid.length === observations.length) continue;
    changed = true;
    if (valid.length) data.reports[id] = valid;
    else delete data.reports[id];
  }
  if (changed) await db.put('state', data, 'overview');
  return data;
}

export async function saveDevice(data: Overview): Promise<void> {
  const reports: Overview['reports'] = {};
  for (const [id, list] of Object.entries(data.reports)) {
    const permitted = list.filter(
      (r) => r.source !== 'ODPT' && r.source !== 'VariFlight' && Date.parse(r.validUntil) > Date.now(),
    );
    if (permitted.length) reports[id] = permitted;
  }
  await (await device()).put('state', { ...data, reports }, 'overview');
}

export async function forgetDevice(): Promise<void> {
  await (await device()).clear('state');
}
