import { describe, expect, it } from 'vitest';
import { postgresImage } from './images.js';
import { SHARED_POSTGRES, readSharedPostgres } from './shared-postgres.js';

const IMAGE = postgresImage();

/** What `docker container inspect` says about the server of tools/test-database.mjs. */
const inspected = (changes: Record<string, unknown> = {}) =>
  JSON.stringify([
    {
      State: { Running: true, Health: { Status: 'healthy' } },
      Config: {
        Image: IMAGE,
        Labels: { [SHARED_POSTGRES.label]: 'true' },
        Env: ['PATH=/bin', 'POSTGRES_USER=somebody', 'POSTGRES_PASSWORD=a=b'],
      },
      NetworkSettings: { Ports: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '49153' }] } },
      ...changes,
    },
  ]);

const config = (changes: Record<string, unknown>) => ({
  Config: {
    ...(JSON.parse(inspected()) as { Config: object }[])[0]?.Config,
    ...changes,
  },
});

describe('the shared test server', () => {
  it('is used with the address, user and password Docker reports', () => {
    expect(readSharedPostgres(inspected(), IMAGE)).toEqual({
      server: { host: '127.0.0.1', port: 49153, user: 'somebody', password: 'a=b' },
    });
  });

  it('is not used in another version than the one this worktree pins', () => {
    const other = `postgres:18.8-alpine3.24@sha256:${'0'.repeat(64)}`;
    expect(readSharedPostgres(inspected(config({ Image: other })), IMAGE)).toEqual({
      unusable: expect.stringContaining('postgres:18.8-alpine3.24') as string,
    });
    // The same tag with another digest is another image, too.
    const rebuilt = `${IMAGE.split('@')[0]}@sha256:${'0'.repeat(64)}`;
    expect(readSharedPostgres(inspected(config({ Image: rebuilt })), IMAGE)).toHaveProperty(
      'unusable',
    );
  });

  it.each([
    ['still starts', { State: { Running: true, Health: { Status: 'starting' } } }],
    ['has stopped', { State: { Running: false } }],
    ['has no label of the tool', config({ Labels: {} })],
    ['has no labels at all', config({ Labels: null })],
    [
      'can be reached from other computers',
      { NetworkSettings: { Ports: { '5432/tcp': [{ HostIp: '0.0.0.0', HostPort: '49153' }] } } },
    ],
    ['has no port', { NetworkSettings: { Ports: {} } }],
    ['has no password', config({ Env: ['POSTGRES_USER=somebody'] })],
  ])('is not used when it %s', (_, changes) => {
    expect(readSharedPostgres(inspected(changes), IMAGE)).toEqual({
      unusable: expect.any(String) as string,
    });
  });
});
