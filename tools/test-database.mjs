// One PostgreSQL server for the integration tests of every worktree on this computer
// (docs/development.md). While it runs, `pnpm test:integration` uses it instead of a container of
// its own; every run has databases of its own there and removes them at the end. Needs Docker.
//
//   pnpm test:db:start    start it, or do nothing if it runs
//   pnpm test:db:status   where it listens and how many test databases it has
//   pnpm test:db:stop     remove it with everything in it, also what killed runs left behind

import { execFile } from 'node:child_process';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
// Node strips the types of these two files; the tests look for the server with the same constants.
import { postgresImage } from '../apps/api/test/integration/images.ts';
import { SHARED_POSTGRES } from '../apps/api/test/integration/shared-postgres.ts';

const { container: NAME, label: LABEL } = SHARED_POSTGRES;
const USER = 'fintrack_test';

const SETTINGS = [
  // Four runs at once, each with some test files in parallel and up to 10 connections per app.
  'max_connections=500',
  // Test data may be lost in a crash.
  'fsync=off',
  'synchronous_commit=off',
  'full_page_writes=off',
];

/** The arguments of `docker` that start the server. */
export function runArguments(image) {
  return [
    ...['run', '--detach', '--rm', '--name', NAME, '--label', `${LABEL}=true`],
    // This computer only; Docker chooses a free port, so it never collides with development.
    ...['--publish', '127.0.0.1::5432'],
    ...['--user', '70:70', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true'],
    ...['--memory', '1g', '--shm-size', '128m'],
    // The data stays in the layer of the container, not in memory: a whole run has hundreds of
    // databases. The tiny tmpfs takes the place of the volume the image would create.
    ...['--env', 'PGDATA=/var/tmp/pgdata', '--tmpfs', '/var/lib/postgresql:size=1m'],
    ...['--env', `POSTGRES_USER=${USER}`, '--env', 'POSTGRES_DB=postgres'],
    // Throwaway value like the one in compose.dev.yaml: only test data, only from this computer.
    ...['--env', 'POSTGRES_PASSWORD=fintrack-test'],
    // Over TCP: while the image sets the server up, it listens on its socket only.
    ...['--health-cmd', `pg_isready --host 127.0.0.1 --username ${USER} --dbname postgres`],
    ...['--health-start-period', '60s', '--health-start-interval', '500ms'],
    ...['--health-interval', '30s', '--health-timeout', '5s'],
    image,
    'postgres',
    ...SETTINGS.flatMap((setting) => ['-c', setting]),
  ];
}

/** Runs `docker` and resolves with its exit code and output. */
function docker(args) {
  return new Promise((resolve, reject) => {
    execFile('docker', args, (error, stdout, stderr) => {
      if (error && typeof error.code !== 'number') reject(error);
      else resolve({ code: error?.code ?? 0, output: error ? stderr : stdout });
    });
  });
}

async function checked(run, args) {
  const { code, output } = await run(args);
  if (code !== 0) throw new Error(`docker ${args[0]} failed: ${output.trim()}`);
  return output;
}

/** The container of this script, or `null`. Another container with its name is an error. */
async function find(run) {
  const { code, output } = await run(['container', 'inspect', NAME]);
  if (code !== 0) {
    if (/no such container/i.test(output)) return null;
    throw new Error(`docker container inspect failed: ${output.trim()}`);
  }
  const [{ State, Config, NetworkSettings }] = JSON.parse(output);
  if (Config.Labels?.[LABEL] !== 'true') {
    throw new Error(`The container ${NAME} was not started by this script; remove it by hand.`);
  }
  const address = NetworkSettings.Ports['5432/tcp']?.[0];
  return {
    image: Config.Image,
    ready: State.Running && State.Health?.Status === 'healthy',
    address: address ? `${address.HostIp}:${address.HostPort}` : 'no port',
  };
}

/**
 * Starts the server unless it runs, and waits until it is ready. Docker gives a name to one
 * container only, so of two calls at the same moment one starts it and the other waits for it.
 */
export async function start(run = docker, { interval = 250, timeout = 60_000 } = {}) {
  const image = postgresImage();
  let started = false;
  let deadline = Date.now() + timeout;
  for (;;) {
    const found = await find(run);
    if (found && found.image !== image) {
      throw new Error(
        `The shared server runs ${found.image}, this worktree pins ${image}. The tests of this ` +
          'worktree start their own container. To replace it: pnpm test:db:stop, when no run uses it.',
      );
    }
    if (found?.ready) return `The shared test server listens on ${found.address} (${image}).`;
    if (Date.now() > deadline) {
      throw new Error(`The shared test server is not ready; see docker logs ${NAME}`);
    }
    if (found === null) {
      if (started) throw new Error('The shared test server stopped again right after its start.');
      const { code, output } = await run(runArguments(image));
      if (code === 0) started = true;
      else if (!/is already in use/i.test(output)) {
        throw new Error(`docker run failed: ${output.trim()}`);
      }
      // Pulling the image may have taken a while.
      if (started) deadline = Date.now() + timeout;
    }
    await sleep(interval);
  }
}

/** Where the server listens and how many test databases it has. */
export async function status(run = docker) {
  const found = await find(run);
  if (found === null) return 'The shared test server is not running (pnpm test:db:start).';
  if (!found.ready) return `The shared test server is not ready (${found.image}).`;
  const count = await checked(run, [
    ...['exec', NAME, 'psql', '--username', USER, '--dbname', 'postgres', '-tAc'],
    "SELECT count(*) FROM pg_database WHERE NOT datistemplate AND datname <> 'postgres'",
  ]);
  return (
    `The shared test server listens on ${found.address} (${found.image}).\n` +
    `Test databases of runs that are active or were killed: ${count.trim()}`
  );
}

/** Removes the server with everything in it. */
export async function stop(run = docker) {
  if ((await find(run)) === null) return 'The shared test server is not running.';
  await checked(run, ['rm', '--force', '--volumes', NAME]);
  return 'The shared test server is removed.';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const commands = { start, status, stop };
  const [name] = process.argv.slice(2);
  try {
    if (!Object.hasOwn(commands, name ?? '')) {
      throw new Error('Usage: node tools/test-database.mjs start | status | stop');
    }
    console.log(await commands[name]());
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
