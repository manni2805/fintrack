// The PostgreSQL server that several runs of the integration tests can share: `pnpm test:db:start`
// (tools/test-database.mjs) starts it, and every run in every worktree finds it by the name of its
// container. A run never takes an address from an environment variable, so it cannot end up in the
// development database by mistake.
//
// The tool imports this file with the type stripping of Node: only types may be imported from other
// files of the tests, and only syntax that disappears with the types is allowed.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { PostgresServer } from './global-setup.js';

/** The container's name, and the label that says it holds nothing but test databases. */
export const SHARED_POSTGRES = {
  container: 'fintrack-test-postgres',
  label: 'fintrack.test-database',
} as const;

/** The server, or why this run must not use the one there is. */
export type SharedPostgres = { server: PostgresServer } | { unusable: string };

/** The parts of `docker container inspect` that are read here. */
interface Inspected {
  State: { Running: boolean; Health?: { Status: string } };
  Config: { Image: string; Labels: Record<string, string> | null; Env: string[] };
  NetworkSettings: { Ports: Record<string, { HostIp: string; HostPort: string }[] | null> };
}

/** Reads the output of `docker container inspect`; `image` is the one this worktree pins. */
export function readSharedPostgres(output: string, image: string): SharedPostgres {
  const [container] = JSON.parse(output) as Inspected[];
  if (container?.Config.Labels?.[SHARED_POSTGRES.label] !== 'true') {
    return { unusable: 'it was not started by pnpm test:db:start' };
  }
  const running = container.Config.Image;
  if (running !== image) return { unusable: `it runs ${running}, this worktree pins ${image}` };
  if (!container.State.Running || container.State.Health?.Status !== 'healthy') {
    return { unusable: 'it is not ready' };
  }
  const variable = (name: string) =>
    container.Config.Env.find((entry) => entry.startsWith(`${name}=`))?.slice(name.length + 1);
  const user = variable('POSTGRES_USER');
  const password = variable('POSTGRES_PASSWORD');
  const address = container.NetworkSettings.Ports['5432/tcp']?.[0];
  if (address?.HostIp !== '127.0.0.1' || user === undefined || password === undefined) {
    return { unusable: 'it was started with other settings' };
  }
  return { server: { host: address.HostIp, port: Number(address.HostPort), user, password } };
}

/** Looks for the shared server; `undefined` if there is none, as in CI. */
export async function findSharedPostgres(image: string): Promise<SharedPostgres | undefined> {
  let output: string;
  try {
    const inspect = ['container', 'inspect', SHARED_POSTGRES.container];
    ({ stdout: output } = await promisify(execFile)('docker', inspect, { timeout: 20_000 }));
  } catch {
    // No such container, or no docker command: Testcontainers reports a Docker that is missing.
    return undefined;
  }
  return readSharedPostgres(output, image);
}
