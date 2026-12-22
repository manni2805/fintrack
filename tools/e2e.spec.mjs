import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanResults, composeVariables, parseArguments, redact } from './e2e.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('parseArguments', () => {
  it('builds the images and passes everything else to Playwright', () => {
    expect(parseArguments(['--', '--project', 'phone-de'])).toEqual({
      build: true,
      playwright: ['--project', 'phone-de'],
    });
    expect(parseArguments(['--no-build'])).toEqual({ build: false, playwright: [] });
  });
});

describe('composeVariables', () => {
  it('sets every variable of compose.yaml, so that none comes from the shell or a .env file', () => {
    const files = ['compose.yaml', 'e2e/compose.e2e.yaml'];
    const text = files.map((file) => readFileSync(path.join(root, file), 'utf8')).join('\n');
    const used = new Set([...text.matchAll(/\$\{([A-Z0-9_]+)/g)].map(([, name]) => name));
    const set = Object.keys(composeVariables({ appUrl: 'https://localhost:1', dir: 'x' }));
    expect([...used].sort()).toEqual(set.sort());
  });
});

describe('redact', () => {
  it('removes the secrets of the run, wherever they are', () => {
    expect(redact('fill("s3cret") and s3cret', ['s3cret', 'other'])).toBe(
      'fill("[removed]") and [removed]',
    );
  });

  it('removes session cookies, CSRF tokens and invitation tokens', () => {
    const text = [
      'cookie: __Host-fintrack_session=abc_-1; a=b',
      '- x-csrf-token: abc.def',
      '"X-CSRF-Token": "abc"',
      'https://localhost:1/invitation#token=abc"',
    ].join('\n');
    expect(redact(text, [])).toBe(
      [
        'cookie: __Host-fintrack_session=[removed]; a=b',
        '- x-csrf-token: [removed]',
        '"X-CSRF-Token": "[removed]"',
        'https://localhost:1/invitation#[removed]"',
      ].join('\n'),
    );
  });
});

describe('cleanResults', () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'fintrack-e2e-spec-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('cleans texts, keeps screenshots and deletes what it cannot clean', () => {
    const inner = path.join(dir, 'test');
    mkdirSync(inner);
    for (const name of ['context.md', 'shot.png', 'trace.zip', 'video.webm']) {
      writeFileSync(path.join(inner, name), 's3cret');
    }
    cleanResults(dir, ['s3cret']);
    expect(readFileSync(path.join(inner, 'context.md'), 'utf8')).toBe('[removed]');
    expect(existsSync(path.join(inner, 'shot.png'))).toBe(true);
    expect(existsSync(path.join(inner, 'trace.zip'))).toBe(false);
    expect(existsSync(path.join(inner, 'video.webm'))).toBe(false);
  });

  it('accepts that there are no results', () => {
    expect(() => cleanResults(path.join(dir, 'missing'), [])).not.toThrow();
  });
});
