import type { DataSource, QueryRunner } from 'typeorm';
import type { Response } from 'supertest';

/** A row to lock: the statement and its parameters. */
export type RowLock = [string, unknown[]];

/** The lock that every write in a household takes first (ADR 0011). */
export const householdLock = (householdId: string): RowLock => [
  'SELECT 1 FROM household WHERE id = $1 FOR UPDATE',
  [householdId],
];

/** Waits until `count` requests of the app wait for a lock. */
async function lockWaitStarted(dataSource: DataSource, count: number): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const [row] = (await dataSource.query(
      `SELECT count(*)::int AS waiting FROM pg_stat_activity
        WHERE wait_event_type = 'Lock' AND datname = current_database()`,
    )) as { waiting: number }[];
    if ((row?.waiting ?? 0) >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('the requests never waited for the row lock');
}

/**
 * Takes the row lock on a second connection, starts the requests, runs `change` on that connection
 * while all of them wait and then commits, which releases them.
 */
export async function whileLocked(
  dataSource: DataSource,
  lock: RowLock,
  requests: (() => PromiseLike<Response>)[],
  change: (runner: QueryRunner) => Promise<unknown> = async () => undefined,
): Promise<Response[]> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  try {
    await runner.startTransaction();
    await runner.query(...lock);
    const pending = Promise.all(requests.map((send) => Promise.resolve(send())));
    await lockWaitStarted(dataSource, requests.length);
    await change(runner);
    await runner.commitTransaction();
    return await pending;
  } finally {
    if (runner.isTransactionActive) await runner.rollbackTransaction();
    await runner.release();
  }
}
