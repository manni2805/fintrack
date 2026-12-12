import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RYUK_IMAGE, mailpitImage, pinTestcontainersImages, postgresImage } from './images.js';

const PINNED = /^[a-z0-9./-]+:[\w.-]+@sha256:[0-9a-f]{64}$/;

describe('images of the integration tests', () => {
  it('reads the pinned PostgreSQL image of compose.dev.yaml', () => {
    expect(postgresImage()).toMatch(PINNED);
    expect(postgresImage()).toMatch(/^postgres:/);
  });

  it('reads the pinned Mailpit image of compose.dev.yaml', () => {
    expect(mailpitImage()).toMatch(PINNED);
    expect(mailpitImage()).toMatch(/^axllent\/mailpit:/);
  });

  it('pins the Ryuk image by digest, in the version the installed Testcontainers expects', () => {
    expect(RYUK_IMAGE).toMatch(PINNED);
    const reaper = readFileSync(
      new URL('../../node_modules/testcontainers/build/reaper/reaper.js', import.meta.url),
      'utf8',
    );
    const expected = /"(testcontainers\/ryuk:[\w.-]+)"/.exec(reaper)?.[1];
    expect(expected).toBeDefined();
    expect(RYUK_IMAGE.split('@')[0]).toBe(expected);
  });

  it('tells Testcontainers to use the pinned Ryuk image', () => {
    const env: Record<string, string | undefined> = {};
    pinTestcontainersImages(env);
    expect(env['RYUK_CONTAINER_IMAGE']).toBe(RYUK_IMAGE);
  });

  it('is applied by the global setup before any container starts', () => {
    const setup = readFileSync(new URL('./global-setup.ts', import.meta.url), 'utf8');
    const body = setup.slice(setup.indexOf('export async function setup'));
    expect(body.indexOf('pinTestcontainersImages(process.env)')).toBeGreaterThan(-1);
    expect(body.indexOf('pinTestcontainersImages(process.env)')).toBeLessThan(
      body.indexOf('.start()'),
    );
  });
});
