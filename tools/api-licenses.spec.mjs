// The licence texts of the API image: tools/api-licenses.mjs collects them from the pruned production
// install during the Docker build, and fails if a package has none (NOTICE).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectLicenses, installedPackages } from './api-licenses.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let dir;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'api-licenses-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Writes a package the way pnpm lays it out: node_modules/.pnpm/<id>/node_modules/<name>. */
function install(name, manifest, files = {}, parent = undefined) {
  const version = manifest.version ?? '1.0.0';
  const store =
    parent ?? path.join('.pnpm', `${name.replace('/', '+')}@${version}`, 'node_modules');
  const folder = path.join(dir, 'node_modules', store, name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name, version, ...manifest }));
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    writeFileSync(path.join(folder, file), content);
  }
}

describe('installedPackages', () => {
  it('finds packages of the pnpm store, with a scope, in two versions and beside the store', () => {
    install('b', { license: 'MIT' });
    install('b', { license: 'MIT', version: '2.0.0' });
    install('@scope/a', { license: 'ISC' });
    install('@manni2805/pane', { license: 'Apache-2.0' }, {}, '.');
    expect(installedPackages(dir).map(({ name, version }) => `${name}@${version}`)).toEqual([
      '@manni2805/pane@1.0.0',
      '@scope/a@1.0.0',
      'b@1.0.0',
      'b@2.0.0',
    ]);
  });
});

describe('collectLicenses', () => {
  it('writes name, licence and every licence file of a package', () => {
    install(
      'a',
      { license: 'Apache-2.0', repository: { url: 'git+https://example.org/a.git' } },
      {
        license: 'TEXT OF A\r\n',
        'NOTICE.md': 'NOTICE OF A',
        'bundle.js.LICENSE.txt': 'BUNDLED IN A',
        'LICENSES/OFL-1.1.txt': 'FONT LICENCE',
        'license.js': 'CODE',
      },
    );
    const { text, problems } = collectLicenses(dir);
    expect(problems).toEqual([]);
    expect(text).toContain('a@1.0.0\nLicense: Apache-2.0\nSource: https://example.org/a.git\n');
    for (const part of ['TEXT OF A\n', 'NOTICE OF A', 'BUNDLED IN A', 'FONT LICENCE']) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain('CODE');
    expect(text).not.toContain('\r');
  });

  it('takes the licence from the README if the whole text is there', () => {
    const readme = '# r\n\nUsage\n\n## Licence\n\nCopyright R\n\nPermission is hereby granted, …\n';
    install('r', { license: 'MIT' }, { 'README.md': readme });
    const { text, problems } = collectLicenses(dir);
    expect(problems).toEqual([]);
    expect(text).toContain('Copyright R');
    expect(text).not.toContain('Usage');
  });

  it('reports a package without a licence text, also if the README names the licence', () => {
    install('x', { license: 'MIT' }, { 'README.md': '## License\n\nMIT\n' });
    install('y', {});
    expect(collectLicenses(dir).problems).toEqual([
      'x@1.0.0 (MIT): no license text',
      'y@1.0.0 (no license in package.json): no license text',
    ]);
  });

  it('uses the text of the main package for the binary of a platform', () => {
    install('@node-rs/argon2', { license: 'MIT' }, { LICENSE: 'ARGON2 TEXT' });
    install('@node-rs/argon2-linux-x64-musl', { license: 'MIT' });
    const { text, problems } = collectLicenses(dir);
    expect(problems).toEqual([]);
    expect(text).toContain('No license file in the package. Same project as @node-rs/argon2');
    expect(text.match(/ARGON2 TEXT/g)).toHaveLength(2);
  });

  it('reports it if the main package is missing', () => {
    install('@node-rs/argon2-linux-x64-musl', { license: 'MIT' });
    expect(collectLicenses(dir).problems).toEqual([
      '@node-rs/argon2-linux-x64-musl@1.0.0 (MIT): no license text',
    ]);
  });

  it('adds the MIT text with the copyright for a known package without a file', () => {
    install('dfa', { license: 'MIT' });
    const { text, problems } = collectLicenses(dir);
    expect(problems).toEqual([]);
    expect(text).toContain('Copyright (c) Devon Govett\n\nPermission is hereby granted');
  });

  it('does not use what it knows about a package after its licence has changed', () => {
    install('dfa', { license: 'GPL-2.0-only' });
    expect(collectLicenses(dir).problems).toEqual(['dfa@1.0.0 (GPL-2.0-only): no license text']);
  });

  it('lists the libraries in libvips and says that their texts are not in the file', () => {
    const readme = '# vips\n\n## Licensing\n\n| glib | LGPLv3 |\n';
    install(
      '@img/sharp-libvips-linuxmusl-x64',
      { license: 'LGPL-3.0-or-later' },
      { 'README.md': readme },
    );
    const { text, problems } = collectLicenses(dir);
    expect(problems).toEqual([]);
    expect(text).toContain('| glib | LGPLv3 |');
    expect(text).toContain('The texts of these licenses are not in this file');
  });

  it('refuses a directory without packages', () => {
    expect(collectLicenses(dir).problems).toEqual(['no packages found']);
  });
});

describe('the API image', () => {
  const dockerfile = readFileSync(path.join(root, 'apps/api/Dockerfile'), 'utf8');

  it('collects the texts after the last package is in place and ships them', () => {
    const run = dockerfile.indexOf('node tools/api-licenses.mjs /out /out/3rdpartylicenses.txt');
    expect(run).toBeGreaterThan(dockerfile.indexOf('cp fonts/Geist-Variable.woff2'));
    expect(dockerfile).toMatch(
      /^COPY --from=build \/out\/3rdpartylicenses\.txt \.\/licenses\/3rdpartylicenses\.txt$/m,
    );
    expect(dockerfile).toMatch(/^COPY LICENSE NOTICE \.\/licenses\/$/m);
  });

  it('is described in NOTICE', () => {
    const notice = readFileSync(path.join(root, 'NOTICE'), 'utf8');
    expect(notice).toContain('/app/licenses/3rdpartylicenses.txt');
  });
});
