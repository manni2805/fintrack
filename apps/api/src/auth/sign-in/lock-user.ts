import type { EntityManager } from 'typeorm';

/**
 * Locks the user's row until the transaction ends, so a sign-in and a change of the second factor
 * of the same user run one after the other: a sign-in that saw no second factor cannot leave a
 * session behind that an enrolment just ended (ADR 0024). Foreign-key checks are not blocked.
 */
export async function lockUser(
  userId: string,
  manager: EntityManager,
): Promise<{ id: string; email: string } | null> {
  const [user] = (await manager.query(
    'SELECT id, email FROM app_user WHERE id = $1 FOR NO KEY UPDATE',
    [userId],
  )) as { id: string; email: string }[];
  return user ?? null;
}

/**
 * Locks the user's row like `lockUser` if the password is still the one set at `passwordChangedAt`.
 * Checking a password takes a while and happens without a lock: a reset or change that committed
 * meanwhile has ended every session, and a sign-in with the old password must not start a new one.
 * Compares the time, not the hash, because a simultaneous sign-in may have hashed the same password
 * again.
 */
export async function lockUserWithPassword(
  userId: string,
  passwordChangedAt: Date | null,
  manager: EntityManager,
): Promise<boolean> {
  const rows = (await manager.query(
    `SELECT 1 FROM app_user
      WHERE id = $1 AND date_trunc('milliseconds', password_changed_at) = $2
        FOR NO KEY UPDATE`,
    [userId, passwordChangedAt],
  )) as unknown[];
  return rows.length === 1;
}
