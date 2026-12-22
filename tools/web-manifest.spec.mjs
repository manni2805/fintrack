// The manifest that makes FinTrack installable: it, index.html, the icon files, the service worker and
// the web server have to fit together.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ICONS, pngInfo } from './app-icons.mjs';

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../apps/web');
const read = (name) => readFileSync(path.join(web, name), 'utf8');
const manifest = JSON.parse(read('public/manifest.webmanifest'));
const indexHtml = read('src/index.html');
const tokens = read('node_modules/@manni2805/pane/styles/tokens.css');
const [lightBackground] = [...tokens.matchAll(/--bg: (#[0-9a-f]{6});/g)].map((match) => match[1]);

describe('manifest.webmanifest', () => {
  it('opens FinTrack in a window of its own', () => {
    expect(manifest).toMatchObject({
      id: '/',
      name: 'FinTrack',
      short_name: 'FinTrack',
      start_url: '/',
      scope: '/',
      display: 'standalone',
    });
  });

  it('has the background of Pane, so that the start does not flash', () => {
    expect(manifest.background_color).toBe(lightBackground);
    expect(manifest.theme_color).toBe(lightBackground);
  });

  it('names every PNG for it with its true size and purpose', () => {
    const files = manifest.icons.filter((icon) => icon.type === 'image/png');
    for (const icon of files) {
      const { width, height } = pngInfo(readFileSync(path.join(web, 'public', icon.src)));
      expect(icon.sizes).toBe(`${width}x${height}`);
    }
    expect(files.map(({ sizes, purpose }) => [sizes, purpose])).toEqual([
      ['192x192', 'any'],
      ['512x512', 'any'],
      ['512x512', 'maskable'],
    ]);
  });
});

describe('index.html', () => {
  const link = (rel) =>
    [...indexHtml.matchAll(/<link ([^>]*)>/g)]
      .filter(([, attributes]) => attributes.includes(`rel="${rel}"`))
      .map(([, attributes]) => /href="([^"]*)"/.exec(attributes)[1]);

  it('links the manifest and icons that exist', () => {
    expect(link('manifest')).toEqual(['manifest.webmanifest']);
    expect(link('icon')).toEqual(['favicon.ico', 'icons/icon.svg']);
    expect(link('apple-touch-icon')).toEqual(['icons/apple-touch-icon.png']);
    for (const href of ['manifest', 'icon', 'apple-touch-icon'].flatMap(link)) {
      expect(existsSync(path.join(web, 'public', href)), href).toBe(true);
    }
  });

  it('lets the app use the whole screen, next to a notch as well', () => {
    const viewport = /<meta name="viewport" content="([^"]*)"/.exec(indexHtml)[1];
    expect(viewport.split(', ')).toContain('viewport-fit=cover');
    expect(read('src/styles.css')).toMatch(
      /body \{\s*padding-right: env\(safe-area-inset-right, 0px\);\s*padding-left: env\(safe-area-inset-left, 0px\);\s*\}/,
    );
  });

  it('uses every icon file somewhere', () => {
    const used = JSON.stringify(manifest) + indexHtml;
    for (const { file } of ICONS) expect(used).toContain(file.replace('apps/web/public/', ''));
  });
});

it('the web server names the media type of the manifest, which its own list lacks', () => {
  const block = /location = \/manifest\.webmanifest \{([^}]*\{ \}[^}]*)\}/.exec(
    read('nginx/fintrack.conf'),
  )?.[1];
  expect(block).toContain('default_type application/manifest+json;');
  expect(block).toContain('security-headers.conf');
  expect(block).toContain('Cache-Control "no-cache"');
});
