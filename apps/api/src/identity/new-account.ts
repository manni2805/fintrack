import type { Language } from '@fintrack/shared';
import type { EntityManager } from 'typeorm';
import type { StoredPassword } from '../auth/password/password-hasher.js';
import { uuidv7 } from '../common/uuid.js';
import { violatedUniqueConstraint } from '../database/unique-violation.js';

export interface NewAccount {
  name: string;
  /** Already normalised (trimmed, NFC). */
  email: string;
  password: StoredPassword;
  language: Language;
  isInstanceAdmin: boolean;
}

export interface CreatedAccount {
  userId: string;
  householdId: string;
}

/**
 * Writes a new account as setup and sign-up create it, inside the caller's transaction: the user,
 * the private household (no name, shown translated; shares everything), the membership as admin
 * with `can_edit`, the preferences with the language used before, and the user's own person for the
 * tax exemption (E2, ADR 0002) – linked to the user, without a name of its own: it shows the
 * account's name. A taken e-mail address fails with the unique violation of `uq_app_user_email`.
 */
export async function insertAccount(
  manager: EntityManager,
  account: NewAccount,
  now: Date,
): Promise<CreatedAccount> {
  const userId = uuidv7(now);
  const householdId = uuidv7(now);
  await manager.query(
    `INSERT INTO app_user (id, name, email, password_hash, password_pepper_id, password_changed_at,
                           is_instance_admin, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $6)`,
    [
      userId,
      account.name,
      account.email,
      account.password.hash,
      account.password.pepperId,
      now,
      account.isInstanceAdmin,
    ],
  );
  await manager.query(
    `INSERT INTO household (id, name, is_private, created_by, created_at)
     VALUES ($1, NULL, true, $2, $3)`,
    [householdId, userId, now],
  );
  await manager.query(
    `INSERT INTO household_member (household_id, user_id, role, can_edit, joined_at)
     VALUES ($1, $2, 'admin', true, $3)`,
    [householdId, userId, now],
  );
  await manager.query(
    `INSERT INTO user_preferences (user_id, active_household_id, language_code, updated_at)
     VALUES ($1, $2, $3, $4)`,
    [userId, householdId, account.language, now],
  );
  await manager.query(
    `INSERT INTO person (id, household_id, user_id, display_name, created_by, created_at)
     VALUES ($1, $2, $3, NULL, $3, $4)`,
    [uuidv7(now), householdId, userId, now],
  );
  return { userId, householdId };
}

/** True if `error` is the unique violation of `app_user.email` (a concurrent sign-up won). */
export function isEmailTaken(error: unknown): boolean {
  return violatedUniqueConstraint(error) === 'uq_app_user_email';
}
