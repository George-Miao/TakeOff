import { Resvg } from '@resvg/resvg-js';
import airlogos from 'airlogos';
import { getAirline, getAssetPath, listAirlines } from 'soaring-symbols';

// Run `bun scripts/airlines.ts` after a catalog update. One sprite keeps the PWA
// install independent of the size of the logbook and of any external logo API.
const images: string[] = [];
const codes = new Map<string, number>();
const names: string[] = [];
for (const airline of listAirlines()) {
  const path = getAssetPath(airline, 'icon') ?? getAssetPath(airline, 'logo');
  if (!path) continue;
  const svg = await Bun.file(new URL(import.meta.resolve(path))).bytes();
  const index = images.push(`data:image/svg+xml;base64,${svg.toBase64()}`) - 1;
  names.push(airline.name);
  // Prefer the primary passenger carrier when a subsidiary shares a code.
  for (const key of [airline.iata, airline.icao, airline.name, ...(airline.aliases ?? []).map(a => a.name)]) {
    if (getAirline(key)?.slug === airline.slug) codes.set(key.toUpperCase(), index);
  }
}

// Supplement the vector catalog with regional airlines indexed only by IATA.
for (const [code, mark] of Object.entries(airlogos)) {
  if (!codes.has(code)) codes.set(code, images.push('png' in mark ? mark.png : mark.svg) - 1);
}

const side = Math.ceil(Math.sqrt(images.length));
const cell = 48;
const pixels = side * cell;
// A transparent gutter prevents adjacent marks bleeding at fractional zoom.
const tiles = images.map((src, i) => {
  const x = (i % side) * cell + 2;
  const y = Math.floor(i / side) * cell + 2;
  return `<image x="${x}" y="${y}" width="44" height="44" xlink:href="${src}"/>`;
});
const sheet = new Resvg(
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${pixels}" height="${pixels}">${tiles.join('')}</svg>`,
).render();
const folder = new URL('../client/travel/', import.meta.url);
const index = { side, codes: Object.fromEntries(codes), names };
await new Bun.Image(sheet.asPng()).webp({ lossless: true }).write(new URL('airlines.webp', folder).pathname);
await Bun.write(new URL('../shared/data/airlines.json', import.meta.url), JSON.stringify(index) + '\n');
console.log(`Generated ${images.length} airline marks in a ${side} by ${side} sprite`);
