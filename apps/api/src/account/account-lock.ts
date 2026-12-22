import type { DataSource, EntityManager } from 'typeorm';
import { type LockedUser, lockUsers } from '../auth/sign-in/lock-user.js';

/**
 * Every household whose row the deletion of an account changes or deletes: those the user belongs
 * to, and those they only created (`created_by` becomes null). In the order in which they are locked.
 */
const HOUSEHOLDS_OF_USER = `
  SELECT h.id FROM household h
   WHERE h.created_by = $1
      OR EXISTS (SELECT 1 FROM household_member m WHERE m.household_id = h.id AND m.user_id = $1)
   ORDER BY h.id`;

/** Each further attempt needs another household that the same user joined or created meanwhile. */
const MAX_ATTEMPTS = 10;

/** The users whose rows are locked: the account, and who else is involved. Missing if gone. */
export type LockedUsers = ReadonlyMap<string, LockedUser>;

/**
 * Runs `action` in one transaction that holds an account with everything around it still, for a
 * change that touches its memberships as well. `involved` are other users, whose rows are locked too;
 * as a function it is asked once the instance settings are locked.
 *
 * The locks come in the order of the rest of the API: the instance settings (as the sign-up), the
 * households by id, then the users by id. From then on nobody can refer to the account, so no
 * membership begins any more. If one began while this waited, its household comes too late for the
 * order, so all locks go and everything starts again.
 *
 * The lock of the settings also keeps the role of the administrator where it is.
 */
export async function withAccountLocked<T>(
  dataSource: DataSource,
  {
    userId,
    involved = [],
  }: {
    userId: string;
    involved?: readonly string[] | ((manager: EntityManager) => Promise<readonly string[]>);
  },
  action: (manager: EntityManager, users: LockedUsers) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const outcome = await dataSource.transaction(async (manager) => {
      await manager.query('SELECT 1 FROM instance_settings WHERE id = 1 FOR UPDATE');
      const others = typeof involved === 'function' ? await involved(manager) : involved;
      const locked = new Set(
        (
          (await manager.query(`${HOUSEHOLDS_OF_USER} FOR UPDATE OF h`, [userId])) as {
            id: string;
          }[]
        ).map(({ id }) => id),
      );
      const users = await lockUsers([userId, ...others], manager, { exclusive: userId });
      // A statement of its own, so it sees what was committed while the locks were awaited.
      const current = (await manager.query(HOUSEHOLDS_OF_USER, [userId])) as { id: string }[];
      if (!current.every(({ id }) => locked.has(id))) return 'householdsChanged';
      return { result: await action(manager, users) };
    });
    if (outcome !== 'householdsChanged') return outcome.result;
  }
  throw new Error('The households of the user kept changing while the account was locked');
}
