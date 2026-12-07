// Renders every D2 diagram in docs/diagrams to an SVG next to it (pnpm docs:diagrams), or
// checks that the committed SVGs match their sources (pnpm docs:diagrams:check, used in CI).
// Files starting with "_" (such as _style.d2) are shared imports, not diagrams.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureD2, ROOT } from './d2.mjs';

const DIAGRAMS = path.join(ROOT, 'docs', 'diagrams');
const GEIST = path.join(ROOT, 'node_modules', 'geist', 'dist', 'fonts', 'geist-sans');

/** All .d2 sources below `dir`, sorted, without shared files starting with "_"; none if `dir` is missing. */
export function listDiagrams(dir) {
  const found = [];
  if (!existsSync(dir)) return found;
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.d2') && !entry.name.startsWith('_')) found.push(full);
    }
  };
  walk(dir);
  return found.sort((a, b) => a.localeCompare(b, 'en'));
}

/** Command line arguments for one deterministic render. */
export function d2Args(input, output, fonts) {
  return [
    '--layout=tala',
    '--tala-seeds=1',
    `--font-regular=${fonts.regular}`,
    `--font-italic=${fonts.italic}`,
    `--font-bold=${fonts.bold}`,
    `--font-semibold=${fonts.semibold}`,
    '--omit-version',
    input,
    output,
  ];
}

const normalise = (svg) => svg.replace(/\r\n/g, '\n');

/** Differences between committed and freshly rendered SVGs (maps of relative path → content). */
export function findStale(committed, rendered) {
  const findings = [];
  for (const [file, svg] of rendered) {
    if (!committed.has(file)) findings.push(`${file} is missing – run pnpm docs:diagrams`);
    else if (normalise(committed.get(file)) !== normalise(svg)) {
      findings.push(`${file} does not match its .d2 source – run pnpm docs:diagrams`);
    }
  }
  return findings.sort((a, b) => a.localeCompare(b, 'en'));
}

const geistFonts = () => ({
  regular: path.join(GEIST, 'Geist-Regular.ttf'),
  italic: path.join(GEIST, 'Geist-Italic.ttf'),
  bold: path.join(GEIST, 'Geist-Bold.ttf'),
  semibold: path.join(GEIST, 'Geist-SemiBold.ttf'),
});

function render(d2, input, output) {
  const result = spawnSync(d2, d2Args(input, output, geistFonts()), {
    cwd: path.dirname(input),
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(`d2 failed for ${path.relative(ROOT, input)}:\n${result.stderr}`);
  }
}

async function main(check) {
  const sources = listDiagrams(DIAGRAMS);
  if (sources.length === 0) {
    console.log('No diagrams in docs/diagrams – nothing to render.');
    return;
  }
  const d2 = await ensureD2();
  const outDir = check ? mkdtempSync(path.join(tmpdir(), 'fintrack-diagrams-')) : DIAGRAMS;
  const committed = new Map();
  const rendered = new Map();
  try {
    for (const source of sources) {
      const rel = path
        .relative(DIAGRAMS, source)
        .split(path.sep)
        .join('/')
        .replace(/\.d2$/, '.svg');
      const target = path.join(check ? outDir : DIAGRAMS, rel.split('/').join(path.sep));
      if (check) {
        const existing = path.join(DIAGRAMS, rel);
        if (existsSync(existing)) committed.set(rel, readFileSync(existing, 'utf8'));
        mkdirSync(path.dirname(target), { recursive: true });
      }
      render(d2, source, target);
      if (check) rendered.set(rel, readFileSync(target, 'utf8'));
      else console.log(`rendered docs/diagrams/${rel.split(path.sep).join('/')}`);
    }
  } finally {
    if (check) rmSync(outDir, { recursive: true, force: true });
  }
  if (check) {
    const findings = findStale(committed, rendered);
    if (findings.length > 0) {
      console.error('Diagram check failed:');
      for (const finding of findings) console.error(`  - ${finding}`);
      process.exit(1);
    }
    console.log(`Diagram check passed: ${sources.length} SVGs match their sources.`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv.includes('--check'));
}
