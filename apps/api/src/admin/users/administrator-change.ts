import type { EntityManager } from 'typeorm';
import type { SignedInSession } from '../../auth/session/auth.guard.js';
import { type LockedUser, lockUsers } from '../../auth/sign-in/lock-user.js';
import { forbidden } from '../../households/access/household-access.js';
import { isAdministrator } from '../../instance/administrator.js';
import { userNotFound } from './admin-user-errors.js';

/**
 * 403 for a change of the administrator's own account. It comes before everything else, so nothing
 * is counted: the profile has these actions for oneself.
 */
export function assertSomebodyElse(admin: SignedInSession, userId: string): void {
  if (admin.userId === userId) throw forbidden();
}

/**
 * Inside the transaction of every change: 403 if the role moved since the guard let the request in,
 * for example while a password was checked. The lock keeps the role where it is until the end.
 */
export async function requireAdministrator(
  admin: SignedInSession,
  manager: EntityManager,
): Promise<void> {
  // A statement of its own: one that waits for the lock could still read the role from before.
  await manager.query('SELECT 1 FROM instance_settings WHERE id = 1 FOR SHARE');
  if (!(await isAdministrator(admin.userId, manager))) throw forbidden();
}

/**
 * The start of a change that concerns only the row of the person: the role, then the rows of both
 * users by id. Returns the person, 404 if the account is gone.
 */
export async function lockPerson(
  admin: SignedInSession,
  userId: string,
  manager: EntityManager,
): Promise<LockedUser> {
  await requireAdministrator(admin, manager);
  const person = (await lockUsers([admin.userId, userId], manager)).get(userId);
  if (person === undefined) throw userNotFound();
  return person;
}
