import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { readSharedPostgres } from '../apps/api/test/integration/shared-postgres.ts';
import { runArguments, start, status, stop } from './test-database.mjs';

const compose = readFileSync(new URL('../compose.dev.yaml', import.meta.url), 'utf8');
const IMAGE = /image: (postgres:\S+)/.exec(compose)[1];
const OTHER_IMAGE = `postgres:1.2@sha256:${'0'.repeat(64)}`;

/** The values of every option `name`. */
const values = (args, name) =>
  args.flatMap((arg, index) => (arg === name ? [args[index + 1]] : []));

/** What Docker would say about a container started with `args`. */
const inspected = (args, health = 'healthy') =>
  JSON.stringify([
    {
      State: { Running: true, Health: { Status: health } },
      Config: {
        Image: args.find((arg) => arg.startsWith('postgres:')),
        Labels: Object.fromEntries(values(args, '--label').map((label) => label.split('='))),
        Env: values(args, '--env'),
      },
      NetworkSettings: { Ports: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '49153' }] } },
    },
  ]);

/** A Docker with at most one container; `onRun` may answer `docker run` itself. */
function fakeDocker({ container = null, onRun } = {}) {
  const fake = {
    container,
    commands: [],
    run: async (args) => {
      fake.commands.push(args[0]);
      const ok = (output = '') => ({ code: 0, output });
      switch (args[0]) {
        case 'container':
          return fake.container === null
            ? { code: 1, output: 'Error response from daemon: No such container: x' }
            : ok(fake.container);
        case 'run':
          if (onRun) return onRun(fake, args);
          fake.container = inspected(args);
          return ok('id');
        case 'rm':
          fake.container = null;
          return ok();
        case 'exec':
          return ok('7\n');
        default:
          throw new Error(`unexpected: docker ${args.join(' ')}`);
      }
    },
  };
  return fake;
}

const quick = { interval: 1, timeout: 200 };

describe('the container', () => {
  const args = runArguments(IMAGE);

  it('is one the integration tests accept', () => {
    expect(readSharedPostgres(inspected(args), IMAGE)).toHaveProperty('server.port', 49153);
  });

  it('listens on this computer only, on a free port that Docker chooses', () => {
    expect(values(args, '--publish')).toEqual(['127.0.0.1::5432']);
  });

  it('keeps nothing: no volume, and it disappears when it stops', () => {
    expect(args).toContain('--rm');
    expect(args.join(' ')).not.toMatch(/--volume|--mount|\s-v\s/);
  });

  it('has a memory limit, trades durability for speed and has room for four runs', () => {
    expect(values(args, '--memory')).toHaveLength(1);
    expect(args).toEqual(
      expect.arrayContaining(['fsync=off', 'synchronous_commit=off', 'full_page_writes=off']),
    );
    const connections = args.find((arg) => arg.startsWith('max_connections='));
    expect(Number(connections.split('=')[1])).toBeGreaterThanOrEqual(400);
  });
});

describe('start', () => {
  it('starts the pinned image of compose.dev.yaml and waits until it is ready', async () => {
    const docker = fakeDocker();
    expect(await start(docker.run, quick)).toContain('127.0.0.1:49153');
    expect(docker.container).toContain(IMAGE);
    expect(docker.commands.filter((command) => command === 'run')).toHaveLength(1);
  });

  it('leaves a server that runs alone', async () => {
    const docker = fakeDocker({ container: inspected(runArguments(IMAGE)) });
    await start(docker.run, quick);
    expect(docker.commands).toEqual(['container']);
  });

  it('waits for the server of somebody who was faster', async () => {
    const docker = fakeDocker({
      onRun: (fake, args) => {
        fake.container = inspected(args, 'starting');
        void sleep(20).then(() => (fake.container = inspected(args)));
        return { code: 125, output: 'Conflict. The container name "/x" is already in use by …' };
      },
    });
    expect(await start(docker.run, quick)).toContain('127.0.0.1:49153');
  });

  it('does not replace a server in another version, which another worktree may use', async () => {
    const docker = fakeDocker({ container: inspected(runArguments(OTHER_IMAGE)) });
    await expect(start(docker.run, quick)).rejects.toThrow('postgres:1.2');
    expect(docker.commands).toEqual(['container']);
  });

  it('reports what Docker says when the server cannot start', async () => {
    const docker = fakeDocker({ onRun: () => ({ code: 125, output: 'no space left' }) });
    await expect(start(docker.run, quick)).rejects.toThrow('no space left');
  });

  it('gives up on a server that does not become ready', async () => {
    const docker = fakeDocker({ container: inspected(runArguments(IMAGE), 'starting') });
    await expect(start(docker.run, quick)).rejects.toThrow('not ready');
  });

  it('gives up on a server that stops again', async () => {
    const docker = fakeDocker({ onRun: () => ({ code: 0, output: 'id' }) });
    await expect(start(docker.run, quick)).rejects.toThrow('stopped again');
  });
});

describe('status', () => {
  it('counts the test databases', async () => {
    const docker = fakeDocker({ container: inspected(runArguments(IMAGE)) });
    expect(await status(docker.run)).toMatch(/127\.0\.0\.1:49153[^]*: 7\b/);
  });

  it('says when no server runs', async () => {
    expect(await status(fakeDocker().run)).toContain('not running');
  });
});

describe('stop', () => {
  it('removes the container, in whatever version', async () => {
    const docker = fakeDocker({ container: inspected(runArguments(OTHER_IMAGE)) });
    await stop(docker.run);
    expect(docker.container).toBeNull();
  });

  it('is content when no server runs', async () => {
    const docker = fakeDocker();
    await stop(docker.run);
    expect(docker.commands).toEqual(['container']);
  });

  it('never removes a container that this script did not start', async () => {
    const foreign = JSON.parse(inspected(runArguments(IMAGE)));
    foreign[0].Config.Labels = {};
    const docker = fakeDocker({ container: JSON.stringify(foreign) });
    await expect(stop(docker.run)).rejects.toThrow('not started by');
    expect(docker.container).not.toBeNull();
  });
});
