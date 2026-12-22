// Names, creation and removal of the test databases. Several test runs may share one PostgreSQL
// server (docs/development.md), so everything a run creates there carries the id of the run.
import { randomBytes } from 'node:crypto';
import { DataSource } from 'typeorm';
import type { PostgresServer } from './global-setup.js';

/** Marks the names of a run; `_` appears in no id, so no other name can contain it by chance. */
const markOf = (runId: string): string => `_${runId}_`;

/** A new name for a database or a role of the run: `<prefix>_<run id>_<random>`. */
export const runName = (prefix: string, runId: string): string =>
  `${prefix}${markOf(runId)}${randomBytes(8).toString('hex')}`;

/** Runs `action` on a connection of the superuser, by default to the database `postgres`. */
export async function onServer<T>(
  server: PostgresServer & { database?: string; connectTimeoutMS?: number },
  action: (postgres: DataSource) => Promise<T>,
): Promise<T> {
  const postgres = new DataSource({
    type: 'postgres',
    host: server.host,
    port: server.port,
    username: server.user,
    password: server.password,
    database: server.database ?? 'postgres',
    connectTimeoutMS: server.connectTimeoutMS,
  });
  await postgres.initialize();
  try {
    return await action(postgres);
  } finally {
    await postgres.destroy();
  }
}

/** Removes the databases and roles of one run, and nothing of another run. */
export async function dropRun(server: PostgresServer, runId: string): Promise<void> {
  const mark = [markOf(runId)];
  await onServer(server, async (postgres) => {
    const databases: { name: string }[] = await postgres.query(
      'SELECT datname AS name FROM pg_database WHERE strpos(datname, $1) > 0',
      mark,
    );
    // FORCE: a test that failed may have left a connection open.
    for (const { name } of databases) await postgres.query(`DROP DATABASE "${name}" WITH (FORCE)`);
    const roles: { name: string }[] = await postgres.query(
      'SELECT rolname AS name FROM pg_roles WHERE strpos(rolname, $1) > 0',
      mark,
    );
    for (const { name } of roles) await postgres.query(`DROP ROLE "${name}"`);
  });
}
