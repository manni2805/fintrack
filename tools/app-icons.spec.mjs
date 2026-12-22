// The icons of the installed app: their sizes, their source and what refers to them.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ICONS, SOURCE, icoOf, pngInfo, rounded } from './app-icons.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = (name) => path.join(root, 'apps/web', name);
const source = readFileSync(path.join(root, SOURCE), 'utf8');
const tokens = readFileSync(file('node_modules/@manni2805/pane/styles/tokens.css'), 'utf8');
/** The first definition is the light theme with the accent petrol. */
const token = (name) => new RegExp(`--${name}: (#[0-9a-f]{6});`).exec(tokens)?.[1];

describe('app-icon.svg', () => {
  it('is the logo of the app: the piggy bank of its icons in the colours of Pane', () => {
    const icons = readFileSync(file('src/app/core/icons/fintrack-icons.ts'), 'utf8');
    const drawing = /'piggy-bank':\s*'([^']+)'/.exec(icons)?.[1];
    expect(source).toContain(`d="${drawing}"`);
    expect(source).toContain(`fill="${token('accent')}"`);
    expect(source).toContain(`stroke="${token('on-accent')}"`);
  });

  it('names the licence of the drawing, as NOTICE does', () => {
    expect(source).toMatch(/Lucide.*ISC/s);
    const notice = readFileSync(path.join(root, 'NOTICE'), 'utf8');
    expect(notice).toContain(SOURCE);
    expect(notice).toContain('apps/web/public/icons/');
  });

  it('keeps the drawing in the safe zone of Pane, a circle of 66 % of the edge', () => {
    // The drawing has 24 units, and no point of it is further than 12 from its centre.
    const scale = Number(/scale\((\d+(?:\.\d+)?)\)/.exec(source)?.[1]);
    const edge = Number(/viewBox="0 0 (\d+) \1"/.exec(source)?.[1]);
    expect((2 * 12 * scale) / edge).toBeLessThanOrEqual(0.66);
  });
});

describe('the icon files', () => {
  it.each(ICONS.map((icon) => [icon.file, icon]))('%s has its size', (_, icon) => {
    const { width, height, alpha } = pngInfo(readFileSync(path.join(root, icon.file)));
    expect([width, height]).toEqual([icon.size, icon.size]);
    // iOS paints transparent parts black, and a mask of Android needs a full square.
    expect(alpha).toBe(icon.shape === 'rounded');
  });

  it('has a favicon as SVG, made from the source', () => {
    expect(readFileSync(file('public/icons/icon.svg'), 'utf8')).toBe(rounded(source));
  });

  it('has a favicon.ico of 32 px for browsers that look for nothing else', () => {
    const ico = readFileSync(file('public/favicon.ico'));
    expect([...ico.subarray(0, 8)]).toEqual([0, 0, 1, 0, 1, 0, 32, 32]);
    expect(pngInfo(ico.subarray(22))).toMatchObject({ width: 32, height: 32 });
  });
});

describe('icoOf', () => {
  it('puts a PNG behind the header', () => {
    const png = Buffer.from('png');
    const ico = icoOf(png, 32);
    expect(ico.readUInt32LE(14)).toBe(3);
    expect(ico.readUInt32LE(18)).toBe(22);
    expect(ico.subarray(22)).toEqual(png);
  });
});

it('ships every file the script writes', () => {
  for (const icon of ICONS) expect(existsSync(path.join(root, icon.file))).toBe(true);
});
