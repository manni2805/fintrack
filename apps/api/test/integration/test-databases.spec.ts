import { randomBytes } from 'node:crypto';
import { describe, expect, inject, it } from 'vitest';
import { dropRun, onServer, runName } from './test-databases.js';

const server = inject('postgres');

const newRun = () => randomBytes(6).toString('hex');

/** The databases and roles of a run that exist. */
const namesOf = (runId: string): Promise<{ name: string }[]> =>
  onServer(server, (postgres) =>
    postgres.query(
      `SELECT datname AS name FROM pg_database WHERE strpos(datname, $1) > 0
        UNION ALL SELECT rolname FROM pg_roles WHERE strpos(rolname, $1) > 0
        ORDER BY name`,
      [runId],
    ),
  );

/**
 * PostgreSQL writes everything that is not on the disk yet before it drops a database. In a container
 * with fsync, next to other test files and on a slow disk, that took 53 seconds.
 */
const DROP_TIMEOUT = 180_000;

/** Several runs may share one server (docs/development.md). */
describe('the databases of a test run', () => {
  it('have names of their own, which PostgreSQL does not cut off', () => {
    const run = newRun();
    const names = Array.from({ length: 20 }, () => runName('Fenchel-db-name', run));
    expect(new Set(names).size).toBe(20);
    for (const name of names) {
      expect(name).toMatch(new RegExp(`^Fenchel-db-name_${run}_[0-9a-f]+$`));
      expect(name.length).toBeLessThanOrEqual(63);
    }
  });

  it(
    'are removed with its roles, even while connected, and those of another run stay',
    { timeout: DROP_TIMEOUT },
    async () => {
      const [mine, other] = [newRun(), newRun()];
      const role = runName('role', mine);
      const owned = runName('Owned', mine);
      const kept = runName('test', other);
      await onServer(server, async (postgres) => {
        await postgres.query(`CREATE ROLE "${role}" LOGIN`);
        await postgres.query(`CREATE DATABASE "${owned}" OWNER "${role}"`);
        await postgres.query(`CREATE DATABASE "${kept}"`);
      });
      try {
        await onServer({ ...server, database: owned }, async (connected) => {
          await connected.query('SELECT 1');
          await dropRun(server, mine);
        });
        expect(await namesOf(mine)).toEqual([]);
        expect(await namesOf(other)).toEqual([{ name: kept }]);
      } finally {
        await dropRun(server, other);
      }
      expect(await namesOf(other)).toEqual([]);
    },
  );
});
