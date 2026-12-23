import { readdir } from 'node:fs/promises';
import { sprite } from './sprite';

// Run `bun scripts/flags.ts` when updating flag-icons.
const folder = new URL('../node_modules/flag-icons/flags/1x1/', import.meta.url);
const output = new URL('../client/history/', import.meta.url);
const images: string[] = [];
const codes: Record<string, number> = {};
for (const file of (await readdir(folder)).sort()) {
  if (!/^[a-z]{2}\.svg$/.test(file)) continue;
  const svg = await Bun.file(new URL(file, folder)).bytes();
  codes[file.slice(0, 2).toUpperCase()] = images.length;
  images.push(`data:image/svg+xml;base64,${svg.toBase64()}`);
}
const side = await sprite(images, new URL('flags.webp', output), 64);
await Bun.write(new URL('flags.json', output), JSON.stringify({ side, codes }) + '\n');
console.log(`Generated ${images.length} flags in a ${side} by ${side} sprite`);
