// Collects the licence texts of the npm packages in the API image into one file (NOTICE). It reads
// what is really installed, and fails if a package has no licence text, so none is left out silently.
// Usage (Docker build of apps/api): node tools/api-licenses.mjs <deployed api dir> <output file>

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LICENSE_FILE =
  /^(licen[cs]e|copying|copyright|notice|third[-_]party)[^/]*$|\.licen[cs]e(\.txt)?$/i;
const NOT_A_TEXT = /\.(c|m)?(js|ts)$|\.(map|json)$/i;
const RULE = '='.repeat(80);

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

const mit = (copyright) => ({ license: 'MIT', text: `${copyright}\n\n${MIT}` });

/**
 * Packages that are published without a licence text, checked by hand. An entry counts only while
 * the package still names this licence: `sameAs` takes the text of a package of the same project,
 * `readme` adds the licence section of its README, `text` is the text itself.
 */
const WITHOUT_FILE = [
  {
    name: /^@fintrack\//,
    license: 'AGPL-3.0-or-later',
    text: 'Part of FinTrack: see the files LICENSE and NOTICE next to this one.',
  },
  { name: /^@node-rs\/argon2-/, license: 'MIT', sameAs: '@node-rs/argon2' },
  {
    name: /^@img\/sharp-libvips-/,
    license: 'LGPL-3.0-or-later',
    readme: true,
    text:
      'The texts of these licenses are not in this file: the package only lists them. ' +
      'Source and build scripts:\n' +
      'https://github.com/libvips/libvips and https://github.com/lovell/sharp-libvips',
  },
  { name: /^@img\/sharp-/, license: 'Apache-2.0', sameAs: 'sharp', readme: true },
  { name: /^proxy-agent-negotiate$/, license: 'MIT', sameAs: 'https-proxy-agent' },
  { name: /^dfa$/, ...mit('Copyright (c) Devon Govett') },
  { name: /^http_ece$/, ...mit('Copyright (c) 2015 Martin Thomson') },
  {
    name: /^brotli$/,
    ...mit(
      'Copyright (c) Devon Govett\n' +
        'Encoder (build/): Copyright (c) 2009, 2010, 2013-2016 by the Brotli Authors\n' +
        'Decoder (dec/): Copyright 2013 Google Inc., under the Apache License, Version 2.0;\n' +
        'its text is in this file under "sharp". For everything else:',
    ),
  },
];

const read = (file) => readFileSync(file, 'utf8').replace(/\r\n?/g, '\n').trim();

function licenseOf({ license, licenses }) {
  const names = [license ?? licenses ?? []].flat().map((entry) => entry.type ?? entry);
  return names.join(' OR ') || 'no license in package.json';
}

/** The packages in one node_modules folder; links lead to packages that are found elsewhere. */
function packagesIn(modules) {
  const folders = (dir) =>
    readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => path.join(dir, entry.name));
  return folders(modules)
    .flatMap((dir) => (path.basename(dir).startsWith('@') ? folders(dir) : [dir]))
    .filter((dir) => existsSync(path.join(dir, 'package.json')))
    .map((dir) => {
      const manifest = JSON.parse(read(path.join(dir, 'package.json')));
      const { name, version, repository } = manifest;
      const source = (repository?.url ?? repository ?? '').replace(/^git\+/, '');
      return { name, version, license: licenseOf(manifest), source, dir };
    });
}

/** Every package of an install by pnpm, sorted by name and version. */
export function installedPackages(dir) {
  const modules = path.join(dir, 'node_modules');
  const store = path.join(modules, '.pnpm');
  const stores = existsSync(store)
    ? readdirSync(store).map((entry) => path.join(store, entry, 'node_modules'))
    : [];
  const id = ({ name, version }) => `${name}@${version}`;
  const found = [modules, ...stores].filter((folder) => existsSync(folder)).flatMap(packagesIn);
  // A package with different peers is in the store more than once.
  return [...new Map(found.map((entry) => [id(entry), entry])).values()].sort((a, b) =>
    id(a) < id(b) ? -1 : 1,
  );
}

function licenseFiles(dir) {
  const inFolder = path.join(dir, 'LICENSES');
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && LICENSE_FILE.test(entry.name))
    .map((entry) => entry.name)
    .filter((name) => !NOT_A_TEXT.test(name));
  const more = existsSync(inFolder) ? readdirSync(inFolder).map((name) => `LICENSES/${name}`) : [];
  return [...names, ...more].sort().map((name) => read(path.join(dir, name)));
}

/** The README from its heading about the licence on, or null. */
function readmeSection(dir) {
  const name = readdirSync(dir).find((file) => /^readme(\.md)?$/i.test(file));
  if (name === undefined) return null;
  const text = read(path.join(dir, name));
  const start = text.search(/^#+ *licen[cs](e|ing)\b/im);
  return start === -1 ? null : text.slice(start);
}

/** The texts of one package; empty if there are none. */
function textsOf(entry, packages) {
  const own = licenseFiles(entry.dir);
  if (own.length > 0) return own;
  const section = readmeSection(entry.dir);
  if (section?.includes('Permission is hereby granted')) return [section];

  const known = WITHOUT_FILE.find(({ name }) => name.test(entry.name));
  if (known === undefined || known.license !== entry.license) return [];
  const texts = [];
  if (known.sameAs !== undefined) {
    const main = packages.find(({ name }) => name === known.sameAs);
    const files = main === undefined ? [] : licenseFiles(main.dir);
    if (files.length === 0) return [];
    texts.push(`No license file in the package. Same project as ${known.sameAs}:`, ...files);
  }
  if (known.readme) {
    if (section === null) return [];
    texts.push(section);
  }
  if (known.text !== undefined) texts.push(known.text);
  return texts;
}

/** The content of the file, and what is missing in it. */
export function collectLicenses(dir) {
  const packages = installedPackages(dir);
  const problems = packages.length === 0 ? ['no packages found'] : [];
  const parts = ['Licenses of the npm packages in the API image of FinTrack.'];
  for (const entry of packages) {
    const id = `${entry.name}@${entry.version}`;
    const texts = textsOf(entry, packages);
    if (texts.length === 0) problems.push(`${id} (${entry.license}): no license text`);
    const source = entry.source === '' ? '' : `Source: ${entry.source}\n`;
    parts.push(`${RULE}\n${id}\nLicense: ${entry.license}\n${source}\n${texts.join('\n\n')}`);
  }
  return { text: `${parts.join('\n\n')}\n`, problems, count: packages.length };
}

function main([dir, outputFile]) {
  if (!dir || !outputFile) {
    console.error('Usage: node tools/api-licenses.mjs <deployed api dir> <output file>');
    return 2;
  }
  const { text, problems, count } = collectLicenses(dir);
  if (problems.length > 0) {
    console.error(`License texts are missing (${problems.length}):`);
    for (const problem of problems) console.error(`  - ${problem}`);
    console.error('Check the license, then add the package to WITHOUT_FILE in this script.');
    return 1;
  }
  writeFileSync(outputFile, text);
  console.log(`Wrote ${outputFile} (${count} packages).`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
