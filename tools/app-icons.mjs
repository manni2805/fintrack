// Makes the icons of the installed app from apps/web/app-icon.svg: PNG files for the manifest and
// for iOS, and the favicons. Run it after a change of the source and commit the result:
//   node tools/app-icons.mjs
// It draws with the Chromium that belongs to the end-to-end tests. If that is missing, run
// `pnpm --filter @fintrack/e2e exec playwright install --only-shell chromium` first.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SOURCE = 'apps/web/app-icon.svg';
const OUTPUT = 'apps/web/public';

/**
 * `rounded`: a tile with transparent corners, shown as it is. `square`: the full square, for systems
 * that cut their own shape out of it (the mask of Android, the corners of iOS).
 */
export const ICONS = [
  { file: `${OUTPUT}/icons/icon-192.png`, size: 192, shape: 'rounded' },
  { file: `${OUTPUT}/icons/icon-512.png`, size: 512, shape: 'rounded' },
  { file: `${OUTPUT}/icons/icon-maskable-512.png`, size: 512, shape: 'square' },
  { file: `${OUTPUT}/icons/apple-touch-icon.png`, size: 180, shape: 'square' },
];

/** The source with round corners, a quarter of the edge as in the logo of the app. */
export function rounded(svg) {
  const result = svg.replace('<rect width="1024" height="1024"', '$& rx="256"');
  if (result === svg) throw new Error(`${SOURCE} has no square of 1024 units`);
  return result;
}

/** Size of a PNG and whether it has transparent parts by its format (colour types 4 and 6). */
export function pngInfo(png) {
  if (png.toString('latin1', 1, 4) !== 'PNG') throw new Error('not a PNG file');
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20), alpha: png[25] >= 4 };
}

/** An .ico file with one image; every current browser reads a PNG in it. */
export function icoOf(png, size) {
  const header = Buffer.alloc(22);
  header.writeUInt16LE(1, 2); // an icon
  header.writeUInt16LE(1, 4); // one image
  header[6] = size;
  header[7] = size;
  header.writeUInt16LE(1, 10); // colour planes
  header.writeUInt16LE(32, 12); // bits per pixel
  header.writeUInt32LE(png.length, 14);
  header.writeUInt32LE(header.length, 18);
  return Buffer.concat([header, png]);
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const { chromium } = createRequire(path.join(root, 'e2e/package.json'))('@playwright/test');
  const square = readFileSync(path.join(root, SOURCE), 'utf8');
  const svg = { square, rounded: rounded(square) };
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const draw = async (shape, size) => {
      await page.setViewportSize({ width: size, height: size });
      await page.setContent(`<style>body{margin:0}svg{display:block}</style>${svg[shape]}`);
      return page.screenshot({ omitBackground: shape === 'rounded' });
    };
    mkdirSync(path.join(root, OUTPUT, 'icons'), { recursive: true });
    for (const { file, size, shape } of ICONS) {
      writeFileSync(path.join(root, file), await draw(shape, size));
    }
    writeFileSync(path.join(root, OUTPUT, 'favicon.ico'), icoOf(await draw('rounded', 32), 32));
    writeFileSync(path.join(root, OUTPUT, 'icons/icon.svg'), svg.rounded);
  } finally {
    await browser.close();
  }
  console.log(`Wrote ${ICONS.length + 2} files to ${OUTPUT}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
