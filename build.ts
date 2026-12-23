import { mkdir, readdir, rm } from 'node:fs/promises';
import { Resvg } from '@resvg/resvg-js';

await rm('dist', { recursive: true, force: true });
await mkdir('dist');
const mark = await Bun.file('public/mark.svg').text();
function icon(svg: string, size: number) {
  return new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
}

// Apple and Android apply their own masks. Extend the sky and keep the plane in the central safe zone.
const square = mark.replace(' mask="url(#to-disc)"', '');
const maskable = square.replace('id="aircraft" transform="', 'id="aircraft" transform="translate(0 50) scale(.92) ');
await Bun.write('dist/apple-touch-icon.png', icon(square, 180));
for (const size of [192, 512]) {
  await Bun.write(`dist/icon-${size}.png`, icon(mark, size));
  await Bun.write(`dist/maskable-${size}.png`, icon(maskable, size));
}
await Bun.write('dist/icon-32.png', icon(mark, 32));
const output = await Bun.build({
  entrypoints: ['public/index.html'],
  target: 'browser',
  outdir: 'dist',
  publicPath: '/',
  minify: true,
  naming: { entry: '[name].[ext]', asset: '[name].[ext]' },
  define: { 'process.env.NODE_ENV': '"production"' },
});
if (!output.success) throw new AggregateError(output.logs, 'Browser build failed');
await Bun.write('dist/font-license.txt', Bun.file('node_modules/@fontsource-variable/inter/LICENSE'));
await Bun.write('dist/space-grotesk-license.txt', Bun.file('node_modules/@fontsource-variable/space-grotesk/LICENSE'));
await Bun.write('dist/victor-mono-license.txt', Bun.file('node_modules/@fontsource-variable/victor-mono/LICENSE'));
await Bun.write('dist/airport-license.txt', Bun.file('shared/data/LICENSE'));
await Bun.write('dist/airline-license.txt', Bun.file('node_modules/soaring-symbols/LICENSE'));
await Bun.write('dist/flag-license.txt', Bun.file('node_modules/flag-icons/LICENSE'));
await Bun.write('dist/map-license.txt', Bun.file('node_modules/world-atlas/LICENSE'));
const assets = (await readdir('dist')).sort();
const serviceWorker = await Bun.build({
  entrypoints: ['public/sw.js', 'public/trip-sw.js'], target: 'browser', format: 'iife', outdir: 'dist',
});
if (!serviceWorker.success) throw new AggregateError(serviceWorker.logs, 'Service worker build failed');
const worker = await Bun.file('dist/sw.js').text();
const hash = new Bun.CryptoHasher('sha256').update(worker);
for (const asset of assets) hash.update(await Bun.file(`dist/${asset}`).bytes());
await Bun.write(
  'dist/sw.js',
  `const CACHE = 'TakeOff-${hash.digest('hex').slice(0, 16)}';\nconst ASSETS = ${JSON.stringify(assets.map((name) => '/' + name))};\n${worker}`,
);
// Install previews and social cards are fetched by browsers and crawlers, not the offline app.
for (const image of ['flights.jpg', 'logbook.jpg', 'preview.png']) {
  await Bun.write(`dist/${image}`, Bun.file(`public/${image}`));
}
console.log(`Built ${assets.length} offline assets and service worker`);
