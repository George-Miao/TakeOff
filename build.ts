import { mkdir, readdir, rm } from 'node:fs/promises';
import { Resvg } from '@resvg/resvg-js';

await rm('dist', { recursive: true, force: true });
await mkdir('dist');
const mark = await Bun.file('public/mark.svg').text();
for (const size of [180, 192, 512]) {
  const icon = new Resvg(mark, { fitTo: { mode: 'width', value: size } });
  await Bun.write(`dist/icon-${size}.png`, icon.render().asPng());
}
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
await Bun.write('dist/map-license.txt', Bun.file('node_modules/world-atlas/LICENSE'));
const assets = (await readdir('dist')).sort();
const serviceWorker = await Bun.build({ entrypoints: ['public/sw.js'], target: 'browser', format: 'iife' });
if (!serviceWorker.success) throw new AggregateError(serviceWorker.logs, 'Service worker build failed');
const worker = await serviceWorker.outputs[0].text();
const hash = new Bun.CryptoHasher('sha256').update(worker);
for (const asset of assets) hash.update(await Bun.file(`dist/${asset}`).bytes());
await Bun.write(
  'dist/sw.js',
  `const CACHE = 'TakeOff-${hash.digest('hex').slice(0, 16)}';\nconst ASSETS = ${JSON.stringify(assets.map((name) => '/' + name))};\n${worker}`,
);
console.log(`Built ${assets.length} offline assets and service worker`);
