import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { d2Args, findStale, listDiagrams } from './render-diagrams.mjs';

describe('listDiagrams', () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'diagrams-'));
    for (const name of ['context.d2', '_style.d2', 'b.d2', 'notes.md']) {
      writeFileSync(path.join(dir, name), '');
    }
    mkdirSync(path.join(dir, 'sub'));
    writeFileSync(path.join(dir, 'sub', 'nested.d2'), '');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('lists the .d2 sources in a stable order and skips shared files starting with "_"', () => {
    expect(
      listDiagrams(dir).map((file) => path.relative(dir, file).split(path.sep).join('/')),
    ).toEqual(['b.d2', 'context.d2', 'sub/nested.d2']);
  });

  it('returns no diagrams when the folder does not exist yet', () => {
    expect(listDiagrams(path.join(dir, 'missing'))).toEqual([]);
  });
});

describe('d2Args', () => {
  it('renders with TALA, the Geist fonts and no random seed', () => {
    const fonts = { regular: 'R.ttf', italic: 'I.ttf', bold: 'B.ttf', semibold: 'S.ttf' };
    expect(d2Args('in.d2', 'out.svg', fonts)).toEqual([
      '--layout=tala',
      '--tala-seeds=1',
      '--font-regular=R.ttf',
      '--font-italic=I.ttf',
      '--font-bold=B.ttf',
      '--font-semibold=S.ttf',
      '--omit-version',
      'in.d2',
      'out.svg',
    ]);
  });
});

describe('findStale', () => {
  it('reports missing and differing SVGs, ignoring line ending differences', () => {
    const committed = new Map([
      ['a.svg', '<svg>a</svg>\n'],
      ['b.svg', '<svg>b</svg>\r\n'],
      ['c.svg', '<svg>old</svg>\n'],
    ]);
    const rendered = new Map([
      ['a.svg', '<svg>a</svg>\n'],
      ['b.svg', '<svg>b</svg>\n'],
      ['c.svg', '<svg>new</svg>\n'],
      ['d.svg', '<svg>d</svg>\n'],
    ]);
    expect(findStale(committed, rendered)).toEqual([
      'c.svg does not match its .d2 source – run pnpm docs:diagrams',
      'd.svg is missing – run pnpm docs:diagrams',
    ]);
  });
});
