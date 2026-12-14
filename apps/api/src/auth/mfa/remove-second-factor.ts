import type { EntityManager } from 'typeorm';
import { UserRecoveryCode } from '../../identity/user-recovery-code.entity.js';

/**
 * Removes authenticator and recovery codes of a user; false, with nothing changed, if there is no
 * confirmed second factor. A function, because the CLI runs without the API's services.
 */
export async function removeSecondFactor(userId: string, manager: EntityManager): Promise<boolean> {
  await manager.delete(UserRecoveryCode, { userId });
  const [, removed] = (await manager.query(
    'DELETE FROM user_totp WHERE user_id = $1 AND confirmed_at IS NOT NULL',
    [userId],
  )) as [unknown, number];
  return removed === 1;
}
