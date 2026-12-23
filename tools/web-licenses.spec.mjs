// The web image serves the licence texts of what it ships (NOTICE): Lucide for FinTrack's icons and
// Angular's 3rdpartylicenses.txt for the npm packages in the bundle, FinTrack's own licence, and the
// licence of the Geist fonts, which Angular leaves out because it only collects a package's LICENSE.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { completeLicenses } from './web-licenses.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');

const rule = '-'.repeat(80);
const angular = (...packages) =>
  `${packages.map(([name, text]) => `\n${rule}\nPackage: ${name}\nLicense: "MIT"\n\n${text}\n`).join('')}${rule}\n`;

describe('completeLicenses', () => {
  it('leaves a file alone in which every package has a text', () => {
    const file = angular(['a', 'TEXT OF A'], ['b', 'TEXT OF B']);
    expect(completeLicenses(file)).toEqual({ text: file, problems: [] });
  });

  it('adds the text of the same project where Angular found no file', () => {
    const file = angular(['@jsverse/utils', ''], ['@jsverse/transloco', 'TEXT OF TRANSLOCO']);
    const { text, problems } = completeLicenses(file);
    expect(problems).toEqual([]);
    expect(text).toContain('Same project as @jsverse/transloco:\n\nTEXT OF TRANSLOCO');
    expect(text.match(/TEXT OF TRANSLOCO/g)).toHaveLength(2);
  });

  it('reports a package without a text, and one whose main package is missing', () => {
    expect(completeLicenses(angular(['x', ''], ['@jsverse/utils', ''])).problems).toEqual([
      'x: no license text',
      '@jsverse/utils: no license text',
    ]);
  });

  it('refuses a file without packages', () => {
    expect(completeLicenses('').problems).toEqual(['no packages found']);
  });
});

describe('web licence texts', () => {
  it('serves the Lucide ISC licence from public/', () => {
    const text = read('apps/web/public/licenses/lucide.txt');
    expect(text).toContain('ISC License');
    expect(text).toContain('Lucide Contributors');
    expect(text).toContain('Cole Bemis');
  });

  it('completes 3rdpartylicenses.txt of the Angular build and serves it', () => {
    const dockerfile = read('apps/web/Dockerfile');
    expect(dockerfile).toContain(
      'node tools/web-licenses.mjs apps/web/dist/web/3rdpartylicenses.txt /out/3rdpartylicenses.txt',
    );
    expect(dockerfile).toMatch(
      /^COPY --from=build \/out\/3rdpartylicenses\.txt \/usr\/share\/nginx\/html\/licenses\/3rdpartylicenses\.txt$/m,
    );
  });

  it('serves the licence of the Geist fonts from Pane and the one of FinTrack', () => {
    const font = read('apps/web/node_modules/@manni2805/pane/LICENSES/OFL-1.1.txt');
    expect(font).toContain('Copyright (c) 2023 Vercel');
    expect(font).toContain('SIL OPEN FONT LICENSE Version 1.1');
    const dockerfile = read('apps/web/Dockerfile');
    expect(dockerfile).toContain(
      'cp apps/web/node_modules/@manni2805/pane/LICENSES/OFL-1.1.txt /out/geist.txt',
    );
    expect(dockerfile).toMatch(
      /^COPY --from=build \/out\/geist\.txt \/usr\/share\/nginx\/html\/licenses\/geist\.txt$/m,
    );
    expect(dockerfile).toMatch(
      /^COPY LICENSE \/usr\/share\/nginx\/html\/licenses\/fintrack\.txt$/m,
    );
  });

  it('names the served files in NOTICE', () => {
    const notice = read('NOTICE');
    expect(notice).toContain('/licenses/lucide.txt');
    expect(notice).toContain('/licenses/3rdpartylicenses.txt');
    expect(notice).toContain('/licenses/geist.txt');
    expect(notice).toContain('/licenses/fintrack.txt');
  });
});
