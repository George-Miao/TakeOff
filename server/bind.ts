import { Database } from 'bun:sqlite';
import { join } from 'node:path';
import { bindLegacy, migrate } from './accounts';
import { readOidc } from './oidc';

const [issuer, subject, ...extra] = Bun.argv.slice(2);
if (!issuer || !subject || extra.length) throw new Error('Usage: bun server/bind.ts <issuer-url> <subject>');
const { DATA_DIR = 'data', OWNER_PASSWORD, PROFILE_NAME } = process.env;
using db = new Database(join(DATA_DIR, 'TakeOff.sqlite'), { readwrite: true, strict: true });
migrate(db, { oidc: readOidc(process.env), password: OWNER_PASSWORD, name: PROFILE_NAME });
bindLegacy(db, { issuer, subject });
console.log('Logbook bound. Restart TakeOff and sign in again.');
