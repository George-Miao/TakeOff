import { Resvg } from '@resvg/resvg-js';

export async function sprite(images: string[], file: URL, cell = 48) {
  const side = Math.ceil(Math.sqrt(images.length));
  const pixels = side * cell;
  // A transparent gutter prevents adjacent images bleeding at fractional zoom.
  const tiles = images.map((src, i) => {
    const x = (i % side) * cell + 2;
    const y = Math.floor(i / side) * cell + 2;
    return `<image x="${x}" y="${y}" width="${cell - 4}" height="${cell - 4}" xlink:href="${src}"/>`;
  });
  const sheet = new Resvg(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${pixels}" height="${pixels}">${tiles.join('')}</svg>`,
  ).render();
  await new Bun.Image(sheet.asPng()).webp({ lossless: true }).write(file.pathname);
  return side;
}
