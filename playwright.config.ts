import { existsSync } from 'node:fs';
import { delimiter, resolve } from 'node:path';
import { defineConfig } from '@playwright/test';

const executablePath = process.platform === 'linux'
  ? process.env.PATH?.split(delimiter).map((dir) => resolve(dir, 'chromium')).find(existsSync)
  : undefined;

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  use: {
    actionTimeout: 5000,
    launchOptions: {
      executablePath,
      args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
    },
  },
});
