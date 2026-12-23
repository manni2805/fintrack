// Completes the file with the licence texts of the npm packages that the Angular build writes. Angular
// leaves the text empty if a package has no licence file; this fails unless the package is known.
// Usage (Docker build of apps/web): node tools/web-licenses.mjs <3rdpartylicenses.txt> <output file>

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Packages without a licence file, checked by hand, and the package of the same project. */
const SAME_PROJECT = { '@jsverse/utils': '@jsverse/transloco' };

const RULE = /^-{80}$/m;
const HEADER = /^\s*Package: (\S+)\nLicense: .*\n/;

export function completeLicenses(file) {
  const sections = file.replace(/\r\n?/g, '\n').split(RULE);
  const texts = new Map();
  for (const section of sections) {
    const header = HEADER.exec(section);
    if (header) texts.set(header[1], section.slice(header[0].length).trim());
  }
  const problems = texts.size === 0 ? ['no packages found'] : [];
  const completed = sections.map((section) => {
    const name = HEADER.exec(section)?.[1];
    if (name === undefined || texts.get(name) !== '') return section;
    const main = SAME_PROJECT[name];
    const text = texts.get(main);
    if (!text) {
      problems.push(`${name}: no license text`);
      return section;
    }
    const note = `No license file in the package. Same project as ${main}:`;
    return `${section.trimEnd()}\n\n${note}\n\n${text}\n\n`;
  });
  return { text: completed.join('-'.repeat(80)), problems };
}

function main([inputFile, outputFile]) {
  if (!inputFile || !outputFile) {
    console.error('Usage: node tools/web-licenses.mjs <3rdpartylicenses.txt> <output file>');
    return 2;
  }
  const { text, problems } = completeLicenses(readFileSync(inputFile, 'utf8'));
  if (problems.length > 0) {
    console.error(`License texts are missing (${problems.length}):`);
    for (const problem of problems) console.error(`  - ${problem}`);
    console.error('Check the license, then add the package to SAME_PROJECT in this script.');
    return 1;
  }
  writeFileSync(outputFile, text);
  console.log(`Wrote ${outputFile}.`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
