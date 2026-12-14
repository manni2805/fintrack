import type { EntityManager } from 'typeorm';
import { UserRecoveryCode } from '../../identity/user-recovery-code.entity.js';

/**
 * Removes authenticator and recovery codes of a user; false if there was no confirmed second factor
 * (a set-up that was only started goes as well). A function, because the CLI runs without the API's
 * services.
 */
export async function removeSecondFactor(userId: string, manager: EntityManager): Promise<boolean> {
  await manager.delete(UserRecoveryCode, { userId });
  const [rows] = (await manager.query(
    'DELETE FROM user_totp WHERE user_id = $1 RETURNING confirmed_at',
    [userId],
  )) as [{ confirmed_at: Date | null }[], number];
  return rows.some((row) => row.confirmed_at !== null);
}
