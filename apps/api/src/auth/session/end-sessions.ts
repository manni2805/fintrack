import type { EntityManager } from 'typeorm';

/**
 * Ends every session of a user, or every one except `keepSessionId`, and every pending sign-in.
 * Returns how many signed-in sessions ended. A function, because the CLI runs without the API's
 * services.
 */
export async function endSessionsOfUser(
  userId: string,
  manager: EntityManager,
  keepSessionId: string | null = null,
): Promise<number> {
  const [rows] = (await manager.query(
    `DELETE FROM user_session
      WHERE pending_user_id = $1 OR (user_id = $1 AND ($2::uuid IS NULL OR id <> $2::uuid))
      RETURNING user_id`,
    [userId, keepSessionId],
  )) as [{ user_id: string | null }[], number];
  return rows.filter((row) => row.user_id !== null).length;
}
