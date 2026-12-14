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
