import type { Database } from 'bun:sqlite';
import { defaults, displayNameLimit, settingsSchema } from '../shared/model';
import { initMonitoring } from './monitor';
import type { OidcConfig } from './oidc';
import { initSources } from './sources';
import { initStore } from './store';
import { initTracks } from './tracks';

export interface Identity {
  issuer: string;
  subject: string;
}

interface LegacyConfig {
  oidc?: OidcConfig;
  password?: string;
  name?: string;
}

function verifiedOwner(db: Database, { oidc, password = '' }: LegacyConfig): Identity | undefined {
  if (!oidc?.sub?.trim()) return;
  const row = db.query<{ password_hash: string }, []>('SELECT password_hash FROM owner WHERE id=1').get();
  if (!row) return;
  // This is the old binary's exact sign-in fingerprint, not a password login.
  const previous = JSON.stringify([password, oidc.issuer, oidc.clientId, oidc.clientSecret, oidc.sub]);
  try {
    if (Bun.password.verifySync(previous, row.password_hash)) return { issuer: oidc.issuer, subject: oidc.sub };
  } catch {
    // An unreadable legacy fingerprint is not proof of ownership.
  }
}

function schema(db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY, issuer TEXT, subject TEXT, legacy INTEGER NOT NULL DEFAULT 0,
      handle TEXT UNIQUE COLLATE NOCASE, UNIQUE(issuer, subject),
      CHECK ((issuer IS NULL) = (subject IS NULL)), CHECK (issuer IS NOT NULL OR legacy=1)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS one_legacy_account ON accounts(legacy) WHERE legacy=1;
    CREATE TABLE IF NOT EXISTS handles (handle TEXT PRIMARY KEY COLLATE NOCASE, account TEXT NOT NULL REFERENCES accounts(id));
    CREATE TABLE IF NOT EXISTS preferences (account TEXT PRIMARY KEY REFERENCES accounts(id), value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS devices (
      account TEXT NOT NULL REFERENCES accounts(id), digest TEXT PRIMARY KEY, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS mcp_token (
      account TEXT PRIMARY KEY REFERENCES accounts(id), digest BLOB NOT NULL UNIQUE, issuedAt TEXT NOT NULL
    );
  `);
  initStore(db);
  initMonitoring(db);
  initSources(db);
  initTracks(db);
}

// Only singleton tables lose a column. All other records gain their owner as
// the first column, including sync receipts and the exact old version numbers.
const legacyTables: Record<string, string> = {
  flights: '*', flight_generation: 'generation', flight_receipts: '*',
  trip_links: '*', trip_link_counts: '*', trip_devices: '*',
  devices: '*', mcp_token: 'digest, issuedAt', preferences: 'value',
  monitor_devices: '*', monitor_hooks: '*', monitor_legs: '*',
  track_paths: '*', track_days: '*', track_calls: '*',
  aero_requests: '*', flightaware_requests: '*',
};

export function migrate(db: Database, previous: LegacyConfig = {}) {
  db.run('PRAGMA foreign_keys=ON');
  db.transaction(() => {
    const tables = new Set(db.query<{ name: string }, []>("SELECT name FROM sqlite_schema WHERE type='table'").all().map((r) => r.name));
    const old = tables.has('owner') || (tables.has('flights') && !db.query("SELECT 1 FROM pragma_table_info('flights') WHERE name='account'").get());
    if (!old) return schema(db);

    const identity = tables.has('owner') ? verifiedOwner(db, previous) : undefined;
    const id = crypto.randomUUID();
    const move = Object.keys(legacyTables).filter((table) => tables.has(table));
    db.exec('DROP INDEX IF EXISTS flights_by_trip; DROP INDEX IF EXISTS track_schedule');
    for (const table of move) db.run(`ALTER TABLE ${table} RENAME TO old_${table}`);
    schema(db);
    db.run('INSERT INTO accounts (id, issuer, subject, legacy) VALUES (?, ?, ?, 1)', [id, identity?.issuer ?? null, identity?.subject ?? null]);
    for (const table of move) {
      db.run(`INSERT INTO ${table} SELECT ?, ${legacyTables[table]} FROM old_${table}`, [id]);
    }
    // Drop dependent trip registrations before the original links they reference.
    for (const table of move.reverse()) db.run(`DROP TABLE old_${table}`);
    db.run('DROP TABLE IF EXISTS owner');
    const saved = db.query<{ value: string }, [string]>('SELECT value FROM preferences WHERE account=?').get(id);
    const settings = saved ? settingsSchema.parse(JSON.parse(saved.value)) : defaults;
    const displayName = settings.displayName ?? previous.name?.trim();
    db.run('INSERT OR REPLACE INTO preferences VALUES (?, ?)', [id, JSON.stringify({
      ...settings, displayName: displayName?.slice(0, displayNameLimit), showTrips: false, showStats: false, handle: undefined,
    })]);
  }).immediate();
}

export function admitted(config: OidcConfig, issuer: string | null, subject: string | null) {
  return issuer === config.issuer && !!subject && (!config.sub || subject === config.sub);
}

export function accountFor(db: Database, identity: Identity) {
  const { issuer, subject } = identity;
  const find = db.query<{ id: string }, [string, string]>('SELECT id FROM accounts WHERE issuer=? AND subject=?');
  return db.transaction(() => {
    const existing = find.get(issuer, subject);
    if (existing) return existing.id;
    const id = crypto.randomUUID();
    db.run('INSERT INTO accounts (id, issuer, subject) VALUES (?, ?, ?)', [id, issuer, subject]);
    return id;
  }).immediate();
}

function revoke(db: Database, id: string) {
  db.run('DELETE FROM devices WHERE account=?', [id]);
  db.run('DELETE FROM mcp_token WHERE account=?', [id]);
  db.run('DELETE FROM monitor_devices WHERE account=?', [id]);
  db.run("UPDATE monitor_hooks SET origin='', digest=NULL WHERE account=?", [id]);
}

export function enforceAdmission(db: Database, config: OidcConfig) {
  db.transaction(() => {
    const accounts = db.query<{ id: string; issuer: string; subject: string }, []>(
      'SELECT id, issuer, subject FROM accounts WHERE issuer IS NOT NULL',
    );
    for (const { id, issuer, subject } of accounts.iterate()) {
      if (!admitted(config, issuer, subject)) revoke(db, id);
    }
  }).immediate();
}

export function bindLegacy(db: Database, { issuer, subject }: Identity) {
  const url = URL.parse(issuer);
  if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash ||
      issuer !== issuer.trim() || !subject.trim())
    throw new Error('Provide an explicit issuer URL and subject.');
  return db.transaction(() => {
    const unclaimed = db.query<{ id: string }, []>('SELECT id FROM accounts WHERE legacy=1 AND issuer IS NULL').get();
    if (!unclaimed) throw new Error('No unclaimed logbook.');
    const target = db.query<{ id: string }, [string, string]>('SELECT id FROM accounts WHERE issuer=? AND subject=?').get(issuer, subject);
    if (target) {
      // A first login can leave an empty sync generation and credentials, but
      // never discard edits, reserved names, personal choices or paid history.
      const data = ['flights', 'flight_receipts', 'preferences', 'handles', 'trip_link_counts', 'trip_links',
        'track_paths', 'track_days', 'track_calls', 'monitor_legs', 'monitor_hooks', 'provider_sources', 'flightaware_requests', 'aero_requests'];
      if (data.some((table) => db.query(`SELECT 1 FROM ${table} WHERE account=? LIMIT 1`).get(target.id)))
        throw new Error('The target account is not empty. No logbooks were changed.');
      revoke(db, target.id);
      db.run('DELETE FROM flight_generation WHERE account=?', [target.id]);
      db.run('DELETE FROM accounts WHERE id=?', [target.id]);
    }
    revoke(db, unclaimed.id);
    db.run('UPDATE accounts SET issuer=?, subject=? WHERE id=?', [issuer, subject, unclaimed.id]);
    return unclaimed.id;
  }).immediate();
}
