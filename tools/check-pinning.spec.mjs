import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkDependencies,
  checkEngines,
  checkImages,
  checkPackageManager,
  checkRepository,
  checkToolLock,
  checkWorkflow,
  checkWorkspaceOverrides,
  isExactVersion,
} from './check-pinning.mjs';

describe('checkRepository', () => {
  let root;
  const write = (file, content) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  };
  const pinnedRepo = () => {
    root = mkdtempSync(path.join(tmpdir(), 'pinning-'));
    write(
      'package.json',
      JSON.stringify({ packageManager: 'pnpm@12.23.0', engines: { node: '26.13.1' } }),
    );
    write('.nvmrc', '26.13.1\n');
  };

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('passes a fully pinned repository', () => {
    pinnedRepo();
    expect(checkRepository(root)).toEqual([]);
  });

  it('checks composite actions under .github/actions', () => {
    pinnedRepo();
    write(
      '.github/actions/setup/action.yml',
      'runs:\n  steps:\n    - uses: actions/setup-node@v7\n',
    );
    expect(checkRepository(root)).toEqual([
      '.github/actions/setup/action.yml:3: action "actions/setup-node@v7" is not pinned to a commit SHA',
    ]);
  });

  it('checks the overrides in pnpm-workspace.yaml', () => {
    pinnedRepo();
    write('pnpm-workspace.yaml', 'overrides:\n  a: ^1.0.0\n');
    expect(checkRepository(root)).toEqual([
      'pnpm-workspace.yaml:2: overrides.a is "^1.0.0" – use an exact version',
    ]);
  });

  it('checks workflows', () => {
    pinnedRepo();
    write('.github/workflows/ci.yml', 'steps:\n  - uses: actions/checkout@v7\n');
    expect(checkRepository(root)).toEqual([
      '.github/workflows/ci.yml:2: action "actions/checkout@v7" is not pinned to a commit SHA',
    ]);
  });

  it('checks every package.json of the workspace, peer dependencies included', () => {
    pinnedRepo();
    write('apps/web/package.json', JSON.stringify({ dependencies: { x: '^1.0.0' } }));
    write('apps/api/package.json', JSON.stringify({ peerDependencies: { y: '>=1' } }));
    write('packages/shared/package.json', JSON.stringify({ devDependencies: { z: '1.0.0' } }));
    write('e2e/package.json', JSON.stringify({ devDependencies: { w: '~2.0.0' } }));
    expect(checkRepository(root)).toEqual([
      'apps/api/package.json: peerDependencies.y is ">=1" – use an exact version',
      'apps/web/package.json: dependencies.x is "^1.0.0" – use an exact version',
      'e2e/package.json: devDependencies.w is "~2.0.0" – use an exact version',
    ]);
  });

  it('accepts workspace:* for internal packages', () => {
    pinnedRepo();
    write(
      'apps/api/package.json',
      JSON.stringify({ dependencies: { '@fintrack/shared': 'workspace:*' } }),
    );
    expect(checkRepository(root)).toEqual([]);
  });

  it('skips package.json files in node_modules, build output and tool caches', () => {
    pinnedRepo();
    for (const dir of ['node_modules/a', 'apps/web/node_modules/b', 'apps/api/dist', '.tools/x']) {
      write(`${dir}/package.json`, JSON.stringify({ dependencies: { x: '^1.0.0' } }));
    }
    expect(checkRepository(root)).toEqual([]);
  });

  it('checks Dockerfiles and Compose files anywhere in the repository', () => {
    pinnedRepo();
    const digest = `sha256:${'e'.repeat(64)}`;
    write('apps/api/Dockerfile', `FROM node:26.13.1@${digest} AS build\nFROM build\n`);
    write('apps/web/Dockerfile.prod', 'FROM nginx:1.29\n');
    write('compose.yaml', 'services:\n  db:\n    image: postgres:18.1\n');
    write('deploy/compose.dev.yml', `services:\n  mail:\n    image: axllent/mailpit@${digest}\n`);
    write('docker-compose.yml', 'services:\n  x:\n    image: redis\n');
    expect(checkRepository(root)).toEqual([
      'apps/web/Dockerfile.prod:1: image "nginx:1.29" is not pinned by digest (@sha256:…)',
      'compose.yaml:3: image "postgres:18.1" is not pinned by digest (@sha256:…)',
      'docker-compose.yml:3: image "redis" is not pinned by digest (@sha256:…)',
    ]);
  });

  it('checks the D2 lock file in tools/', () => {
    pinnedRepo();
    write('tools/d2.lock.json', JSON.stringify({ version: '0.10', assets: {} }));
    expect(checkRepository(root)).toEqual([
      'tools/d2.lock.json: version "0.10" is not exact',
      'tools/d2.lock.json: no assets with checksums',
    ]);
  });
});

describe('isExactVersion', () => {
  it.each(['1.2.3', '22.3.0', '0.0.1', '1.0.0-rc.1', '1.0.0+build.5', 'npm:other@1.2.3'])(
    'accepts %s',
    (spec) => expect(isExactVersion(spec)).toBe(true),
  );

  it.each([
    '^1.2.3',
    '~1.2.3',
    '>=1.2.3',
    '<2',
    '1.2',
    '1.x',
    '*',
    'latest',
    'next',
    '1.2.3 || 2.0.0',
    '1.2.3 - 2.0.0',
    'github:owner/repo',
    'https://example.com/pkg.tgz',
    'npm:other@^1.2.3',
  ])('rejects %s', (spec) => expect(isExactVersion(spec)).toBe(false));
});

describe('checkDependencies', () => {
  it('reports ranges in every dependency section with file and name', () => {
    const pkg = {
      dependencies: { a: '1.0.0', b: '^1.0.0' },
      devDependencies: { c: '~2.0.0' },
      optionalDependencies: { d: 'latest' },
    };
    expect(checkDependencies(pkg, 'package.json')).toEqual([
      'package.json: dependencies.b is "^1.0.0" – use an exact version',
      'package.json: devDependencies.c is "~2.0.0" – use an exact version',
      'package.json: optionalDependencies.d is "latest" – use an exact version',
    ]);
  });

  it('rejects peer dependency ranges (FinTrack publishes no library)', () => {
    const pkg = { peerDependencies: { '@angular/core': '>=22.0.0 <23.0.0' } };
    expect(checkDependencies(pkg, 'package.json')).toEqual([
      'package.json: peerDependencies.@angular/core is ">=22.0.0 <23.0.0" – use an exact version',
    ]);
  });

  it('rejects pnpm.overrides, which pnpm 12 ignores in package.json', () => {
    expect(checkDependencies({ pnpm: { overrides: { x: '1.0.0' } } }, 'package.json')).toEqual([
      'package.json: pnpm.overrides is ignored by pnpm – move it to pnpm-workspace.yaml',
    ]);
  });

  it('accepts workspace:* and rejects other workspace ranges', () => {
    const pkg = {
      dependencies: { a: 'workspace:*', b: 'workspace:^', c: 'workspace:~', d: 'workspace:^1.0.0' },
    };
    expect(checkDependencies(pkg, 'package.json')).toEqual([
      'package.json: dependencies.b is "workspace:^" – use an exact version',
      'package.json: dependencies.c is "workspace:~" – use an exact version',
      'package.json: dependencies.d is "workspace:^1.0.0" – use an exact version',
    ]);
  });

  it('returns no findings for a fully pinned package', () => {
    expect(checkDependencies({ devDependencies: { a: '1.0.0' } }, 'package.json')).toEqual([]);
  });
});

describe('checkWorkspaceOverrides', () => {
  const file = 'pnpm-workspace.yaml';

  it('accepts exact versions, also for scoped, quoted and nested selectors', () => {
    const text = [
      'overrides:',
      '  # why',
      "  '@scope/a>b': 1.2.3 # fixed",
      "  c@1.0.0: '1.0.1'",
      '',
      'saveExact: true',
    ].join('\n');
    expect(checkWorkspaceOverrides(text, file)).toEqual([]);
  });

  it('reports ranges with their line', () => {
    const text = "packages:\n  - '.'\noverrides:\n  'a>b': ^1.0.0\n  c: '>=2'\n";
    expect(checkWorkspaceOverrides(text, file)).toEqual([
      'pnpm-workspace.yaml:4: overrides.a>b is "^1.0.0" – use an exact version',
      'pnpm-workspace.yaml:5: overrides.c is ">=2" – use an exact version',
    ]);
  });

  it.each(['overrides: # why', '"overrides":', "'overrides':", 'overrides :'])(
    'finds the block after %s',
    (key) => {
      expect(checkWorkspaceOverrides(`${key}\n  a: ^1.0.0\n`, file)).toEqual([
        'pnpm-workspace.yaml:2: overrides.a is "^1.0.0" – use an exact version',
      ]);
    },
  );

  it('treats # as a comment only after a space', () => {
    expect(checkWorkspaceOverrides('overrides:\n  a: 1.0.0#x\n', file)).toEqual([
      'pnpm-workspace.yaml:2: overrides.a is "1.0.0#x" – use an exact version',
    ]);
  });

  it('reports an inline map, which it cannot check', () => {
    expect(checkWorkspaceOverrides('overrides: { a: ^1.0.0 }\n', file)).toEqual([
      'pnpm-workspace.yaml:1: write overrides as a block, one per line',
    ]);
  });

  it('ignores other settings', () => {
    expect(checkWorkspaceOverrides('allowBuilds:\n  esbuild: false\n', file)).toEqual([]);
  });
});

describe('checkPackageManager', () => {
  it('requires pnpm with an exact version', () => {
    expect(checkPackageManager({ packageManager: 'pnpm@12.23.0' })).toEqual([]);
    expect(checkPackageManager({ packageManager: 'pnpm@12' })).toHaveLength(1);
    expect(checkPackageManager({ packageManager: 'npm@11.0.0' })).toHaveLength(1);
    expect(checkPackageManager({})).toHaveLength(1);
  });

  it('accepts an integrity hash after the version', () => {
    expect(checkPackageManager({ packageManager: 'pnpm@12.23.0+sha512.abc' })).toEqual([]);
  });
});

describe('checkEngines', () => {
  it('requires engines.node to be exact and equal to .nvmrc', () => {
    expect(checkEngines({ engines: { node: '26.13.1' } }, '26.13.1\n')).toEqual([]);
    expect(checkEngines({ engines: { node: '>=26' } }, '26.13.1')).toHaveLength(1);
    expect(checkEngines({ engines: { node: '26.13.0' } }, '26.13.1')).toEqual([
      'package.json: engines.node "26.13.0" differs from .nvmrc "26.13.1"',
    ]);
    expect(checkEngines({}, '26.13.1')).toHaveLength(1);
  });

  it('requires .nvmrc to hold an exact version', () => {
    expect(checkEngines({ engines: { node: '26' } }, '26\n')).toContain(
      '.nvmrc: "26" is not an exact version',
    );
  });
});

describe('checkWorkflow', () => {
  const sha = 'a'.repeat(40);

  it('accepts actions pinned by commit SHA with a version comment', () => {
    const yml = `steps:\n  - uses: actions/checkout@${sha} # v5.0.0\n  - uses: ./local-action\n`;
    expect(checkWorkflow(yml, 'ci.yml')).toEqual([]);
  });

  it('rejects tags, branches and missing comments', () => {
    const yml = [
      'steps:',
      '  - uses: actions/checkout@v5',
      '  - uses: actions/setup-node@main',
      `  - uses: pnpm/action-setup@${sha}`,
    ].join('\n');
    expect(checkWorkflow(yml, 'ci.yml')).toEqual([
      'ci.yml:2: action "actions/checkout@v5" is not pinned to a commit SHA',
      'ci.yml:3: action "actions/setup-node@main" is not pinned to a commit SHA',
      `ci.yml:4: action "pnpm/action-setup@${sha}" needs a version comment like "# v1.2.3"`,
    ]);
  });

  it('handles quoted values and reusable workflows', () => {
    const yml = `jobs:\n  x:\n    uses: "owner/repo/.github/workflows/w.yml@${sha}" # v1.0.0\n`;
    expect(checkWorkflow(yml, 'ci.yml')).toEqual([]);
  });

  it('requires docker actions to use a digest', () => {
    expect(checkWorkflow('  - uses: docker://alpine:3.20\n', 'ci.yml')).toHaveLength(1);
    expect(checkWorkflow(`  - uses: docker://alpine@sha256:${'b'.repeat(64)}\n`, 'ci.yml')).toEqual(
      [],
    );
  });
});

describe('checkImages', () => {
  const digest = `sha256:${'c'.repeat(64)}`;

  it('requires container images in workflows to be pinned by digest', () => {
    const yml = [
      'jobs:',
      '  visual:',
      `    container: mcr.microsoft.com/playwright:v1.65.1-noble@${digest}`,
      '  other:',
      '    container:',
      '      image: node:26',
    ].join('\n');
    expect(checkImages(yml, 'ci.yml')).toEqual([
      'ci.yml:6: image "node:26" is not pinned by digest (@sha256:…)',
    ]);
  });

  it('checks FROM lines in Dockerfiles', () => {
    expect(checkImages(`FROM node:26@${digest}\nFROM scratch\n`, 'Dockerfile')).toEqual([]);
    expect(checkImages('FROM node:26 AS build\n', 'Dockerfile')).toEqual([
      'Dockerfile:1: image "node:26" is not pinned by digest (@sha256:…)',
    ]);
  });

  it('accepts FROM lines that name an earlier build stage', () => {
    const dockerfile = [
      `FROM node:26.13.1@${digest} AS build`,
      'FROM build AS test',
      `FROM --platform=linux/amd64 node:26.13.1@${digest} AS Runtime`,
      'FROM runtime',
    ].join('\n');
    expect(checkImages(dockerfile, 'Dockerfile')).toEqual([]);
  });

  it('does not accept a stage that is defined only later', () => {
    expect(checkImages(`FROM build\nFROM node:26@${digest} AS build\n`, 'Dockerfile')).toEqual([
      'Dockerfile:1: image "build" is not pinned by digest (@sha256:…)',
    ]);
  });

  it('checks images used by COPY --from', () => {
    const dockerfile = [
      `FROM node:26.13.1@${digest} AS build`,
      'COPY --from=build /app /app',
      'COPY --from=busybox:1.37 /bin/busybox /busybox',
      `COPY --from=busybox:1.37@${digest} /bin/busybox /busybox`,
    ].join('\n');
    expect(checkImages(dockerfile, 'Dockerfile')).toEqual([
      'Dockerfile:3: image "busybox:1.37" is not pinned by digest (@sha256:…)',
    ]);
  });

  it('accepts the name of an image Compose builds itself and never pulls (pull_policy: build or never)', () => {
    const compose = [
      'services:',
      '  api:',
      '    image: fintrack-api:local',
      '    pull_policy: build',
      '    build:',
      '      context: .',
      '  migrate:',
      '    pull_policy: never',
      '    image: fintrack-api:local',
      '  web:',
      '    image: fintrack-web:local',
      '    build:',
      '      context: .',
      '  other:',
      '    image: redis:8',
      '    environment:',
      '      pull_policy: build',
    ].join('\n');
    expect(checkImages(compose, 'compose.yaml')).toEqual([
      'compose.yaml:11: image "fintrack-web:local" is not pinned by digest (@sha256:…)',
      'compose.yaml:15: image "redis:8" is not pinned by digest (@sha256:…)',
    ]);
  });

  it('checks image references in JSON tool configuration', () => {
    expect(checkImages(`{ "image": "mcr.microsoft.com/playwright:v1.65.1" }`, 'x.json')).toEqual([
      'x.json:1: image "mcr.microsoft.com/playwright:v1.65.1" is not pinned by digest (@sha256:…)',
    ]);
  });
});

describe('checkToolLock', () => {
  const hash = 'd'.repeat(64);

  it('accepts an exact version with a SHA-256 for every asset', () => {
    const lock = {
      name: 'd2',
      version: '0.10.1',
      assets: { 'linux-x64': { file: 'f', sha256: hash } },
    };
    expect(checkToolLock(lock, 'tools/d2.lock.json')).toEqual([]);
  });

  it('reports a range, missing assets and malformed checksums', () => {
    const lock = {
      name: 'd2',
      version: '^0.10',
      assets: { 'linux-x64': { file: 'f', sha256: 'x' } },
    };
    expect(checkToolLock(lock, 'l.json')).toEqual([
      'l.json: version "^0.10" is not exact',
      'l.json: assets.linux-x64.sha256 is not a SHA-256 hex digest',
    ]);
    expect(checkToolLock({ name: 'd2', version: '0.10.1', assets: {} }, 'l.json')).toEqual([
      'l.json: no assets with checksums',
    ]);
  });
});
