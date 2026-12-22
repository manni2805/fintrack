// The inline script in apps/web/src/index.html applies the cached appearance before the body
// renders (ADR 0003). These tests run it in a sandbox and check that the CSP tooling hashes it.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { buildContentSecurityPolicy, inspectIndexHtml } from './web-csp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const indexHtml = readFileSync(path.join(root, 'apps/web/src/index.html'), 'utf8');
// The same pattern as inspectIndexHtml in web-csp.mjs: any case, attributes, `</script >` end tags.
const inlineScripts = [...indexHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi)]
  .filter(([, attributes]) => !/\bsrc\s*=/i.test(attributes))
  .map((m) => m[2]);
const script = inlineScripts[0] ?? '';

const tokens = readFileSync(
  path.join(root, 'apps/web/node_modules/@manni2805/pane/styles/tokens.css'),
  'utf8',
);
/** Pane's page background, light then dark. */
const [LIGHT, DARK] = [...tokens.matchAll(/--bg: (#[0-9a-f]{6});/g)].map((match) => match[1]);
const [, startColour] = /<meta name="theme-color" content="([^"]*)" \/>/.exec(indexHtml) ?? [];

/** The colour around the page (theme-color) after the script ran. */
function themeColour(options) {
  const meta = { content: startColour };
  run(options, meta);
  return meta.content;
}

/** Runs the script against a fake <html>, storage and colour-scheme query. */
function run(
  { cached, systemDark = false, storageThrows = false, noMatchMedia = false } = {},
  meta = {},
) {
  const attributes = new Map();
  const context = {
    document: {
      querySelector: (selector) => (selector === 'meta[name=theme-color]' ? meta : null),
      documentElement: {
        setAttribute: (name, value) => attributes.set(name, String(value)),
        removeAttribute: (name) => attributes.delete(name),
      },
    },
    localStorage: {
      getItem: (key) => {
        if (storageThrows) throw new Error('SecurityError');
        return key === 'fintrack-appearance' ? (cached ?? null) : null;
      },
    },
    matchMedia: noMatchMedia
      ? undefined
      : (query) => ({ matches: query === '(prefers-color-scheme: dark)' && systemDark }),
  };
  vm.runInNewContext(script, context);
  return Object.fromEntries(attributes);
}

const json = (value) => JSON.stringify(value);

describe('index.html: inline appearance script (first paint)', () => {
  it('is the only inline script, in <head>, and small', () => {
    expect(inlineScripts).toHaveLength(1);
    expect(indexHtml.indexOf('<script>')).toBeLessThan(indexHtml.indexOf('</head>'));
    expect(script.length).toBeLessThan(1000);
  });

  it.each([
    [
      'dark, blue, soft',
      json({ theme: 'dark', accent: 'blue', palette: 'soft' }),
      false,
      { 'data-theme': 'dark', 'data-accent': 'blue', 'data-palette': 'soft' },
    ],
    [
      'light, berry, standard',
      json({ theme: 'light', accent: 'berry', palette: 'standard' }),
      true,
      { 'data-theme': 'light', 'data-accent': 'berry' },
    ],
    [
      'system on a dark system',
      json({ theme: 'system', accent: 'violet', palette: 'standard' }),
      true,
      { 'data-theme': 'dark', 'data-accent': 'violet' },
    ],
    [
      'system on a light system',
      json({ theme: 'system', accent: 'petrol', palette: 'soft' }),
      false,
      { 'data-theme': 'light', 'data-palette': 'soft' },
    ],
    ['no cache on a dark system', undefined, true, { 'data-theme': 'dark' }],
    ['no cache on a light system', undefined, false, { 'data-theme': 'light' }],
  ])('applies %s like ThemeService', (_, cached, systemDark, expected) => {
    expect(run({ cached, systemDark })).toEqual(expected);
  });

  it.each([
    ['unknown values', json({ theme: 'sepia', accent: 'orange', palette: 'default' })],
    [
      'an attribute injection attempt',
      json({ theme: 'dark" onload="x', accent: 'blue x', palette: 1 }),
    ],
    ['broken JSON', '{theme'],
    ['JSON null', 'null'],
    ['an array', '["dark"]'],
  ])('accepts only known values: %s → system theme, no accent or palette', (_, cached) => {
    expect(run({ cached, systemDark: true })).toEqual({ 'data-theme': 'dark' });
  });

  it.each([
    ['light', json({ theme: 'light' }), true, LIGHT],
    ['dark', json({ theme: 'dark' }), false, DARK],
    ['system on a light system', undefined, false, LIGHT],
    ['system on a dark system', undefined, true, DARK],
  ])('gives the window the background of Pane: %s', (_, cached, systemDark, colour) => {
    expect(startColour).toBe(LIGHT);
    expect(themeColour({ cached, systemDark })).toBe(colour);
  });

  it('never throws, also without storage or matchMedia', () => {
    expect(() => run({ storageThrows: true })).not.toThrow();
    expect(() => run({ noMatchMedia: true })).not.toThrow();
    expect(run({ cached: json({ theme: 'dark' }), noMatchMedia: true })).toEqual({
      'data-theme': 'dark',
    });
  });

  it('is allowed by its hash in the header policy when autoCsp lists it (ADRs 0013, 0021)', () => {
    const hash = (text) =>
      `'sha256-${createHash('sha256').update(text.replace(/\r\n?/g, '\n'), 'utf8').digest('base64')}'`;
    const loader = "(() => { const scripts = [['main-ABC.js', 'module']]; })();";
    const built = [
      '<!doctype html><html lang="en"><head>',
      `<meta http-equiv="Content-Security-Policy" content="script-src 'strict-dynamic' ${hash(script)} ${hash(loader)} https: 'unsafe-inline';object-src 'none';base-uri 'self';">`,
      `<meta charset="utf-8"/><script>${script}</script>`,
      `</head><body><ft-root></ft-root><script>${loader}</script></body></html>`,
    ].join('\n');
    const { scriptHashes, problems } = inspectIndexHtml(built);
    expect(problems).toEqual([]);
    expect(buildContentSecurityPolicy(scriptHashes)).toContain(
      `script-src 'self' ${hash(script)} ${hash(loader)}`,
    );
  });
});
