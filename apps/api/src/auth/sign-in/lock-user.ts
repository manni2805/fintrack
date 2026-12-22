import { ErrorCode } from '@fintrack/shared';
import type { EntityManager } from 'typeorm';
import { ApiException } from '../../http/api-exception.js';

/** A user whose row is locked, as it is now. */
export interface LockedUser {
  id: string;
  email: string;
  /** The administrator keeps the account from being used (ADR 0030). */
  deactivated: boolean;
}

const LOCKED_USER = 'id, email, deactivated_at IS NOT NULL AS deactivated';

/**
 * Locks the user's row until the transaction ends, so a sign-in and a change of the second factor
 * of the same user run one after the other: a sign-in that saw no second factor cannot leave a
 * session behind that an enrolment just ended (ADR 0024). Foreign-key checks are not blocked.
 */
export async function lockUser(userId: string, manager: EntityManager): Promise<LockedUser | null> {
  const [user] = (await manager.query(
    `SELECT ${LOCKED_USER} FROM app_user WHERE id = $1 FOR NO KEY UPDATE`,
    [userId],
  )) as LockedUser[];
  return user ?? null;
}

/**
 * Locks the rows of several users like `lockUser`, by id: whoever needs more than one takes them in
 * this order, so two transactions never wait for each other. A user who is gone is missing.
 *
 * `exclusive` is one of them whose row nobody may even refer to until the end, for an account that
 * is being deleted or must not join a household meanwhile.
 */
export async function lockUsers(
  userIds: readonly string[],
  manager: EntityManager,
  { exclusive }: { exclusive?: string } = {},
): Promise<Map<string, LockedUser>> {
  const users = new Map<string, LockedUser>();
  // Lower-case ids sort as text like uuid does in the database.
  for (const id of [...new Set(userIds)].sort()) {
    const [user] = (await manager.query(
      `SELECT ${LOCKED_USER} FROM app_user WHERE id = $1
          FOR ${id === exclusive ? 'UPDATE' : 'NO KEY UPDATE'}`,
      [id],
    )) as LockedUser[];
    if (user !== undefined) users.set(id, user);
  }
  return users;
}

/**
 * Locks the user's row like `lockUser` if the password is still the one set at `passwordChangedAt`,
 * otherwise `null`.
 * Checking a password takes a while and happens without a lock: a reset or change that committed
 * meanwhile has ended every session, and a sign-in with the old password must not start a new one.
 * Compares the time, not the hash, because a simultaneous sign-in may have hashed the same password
 * again.
 */
export async function lockUserWithPassword(
  userId: string,
  passwordChangedAt: Date | null,
  manager: EntityManager,
): Promise<LockedUser | null> {
  const [user] = (await manager.query(
    `SELECT ${LOCKED_USER} FROM app_user
      WHERE id = $1 AND date_trunc('milliseconds', password_changed_at) = $2
        FOR NO KEY UPDATE`,
    [userId, passwordChangedAt],
  )) as LockedUser[];
  return user ?? null;
}

/**
 * Keeps the user's row until the transaction ends, so the account cannot be deleted meanwhile; false
 * if it is already gone. Blocks nothing else.
 *
 * A transaction that locks rows belonging to a user (a session, the preferences, an invitation they
 * made) and refers to the user as well calls this first, but after `lockHousehold`. Deleting an
 * account locks in the same order; the other way round the two would wait for each other.
 */
export async function keepUser(userId: string, manager: EntityManager): Promise<boolean> {
  const rows = (await manager.query('SELECT 1 FROM app_user WHERE id = $1 FOR KEY SHARE', [
    userId,
  ])) as unknown[];
  return rows.length === 1;
}

/** `keepUser` for the signed-in user: 401 if the account was deleted, like for an ended session. */
export async function requireUser(userId: string, manager: EntityManager): Promise<void> {
  if (!(await keepUser(userId, manager))) throw new ApiException(401, ErrorCode.UNAUTHENTICATED);
}
