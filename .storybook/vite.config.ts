import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  envDir: false,
  server: {
    fs: { deny: ['.env', '.env.*', '.infisical*', '*.{crt,pem}', '**/.git/**', `${resolve('data')}/**`] },
  },
  resolve: {
    alias: {
      '@/hooks/useFlights': resolve('stories/store.ts'),
      '@/utils/device': resolve('stories/store.ts'),
      '@': resolve('client'),
      '@shared': resolve('shared'),
    },
  },
});
