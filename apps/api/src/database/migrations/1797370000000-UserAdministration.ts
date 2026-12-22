import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * What the administration shows and changes about a user (data model: `app_user`; ADR 0030).
 *
 * - `deactivated_at`: since when the account cannot be used. Null for every account so far.
 * - `last_sign_in_at`: the last completed sign-in. The audit log keeps sign-ins for 180 days only, so
 *   the newest one that is left fills it; without one it stays null (“never signed in”).
 * - One pass over the sign-ins of the audit log. Reverting drops both columns: a deactivated account
 *   can sign in again.
 */
export class UserAdministration1797370000000 implements MigrationInterface {
  name = 'UserAdministration1797370000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE app_user
        ADD COLUMN deactivated_at timestamptz NULL,
        ADD COLUMN last_sign_in_at timestamptz NULL`);
    await queryRunner.query(`
      UPDATE app_user u SET last_sign_in_at = s.at
        FROM (SELECT actor_user_id, max(occurred_at) AS at FROM audit_event
               WHERE action = 'auth.signIn.succeeded' GROUP BY actor_user_id) s
       WHERE s.actor_user_id = u.id`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE app_user DROP COLUMN last_sign_in_at, DROP COLUMN deactivated_at`,
    );
  }
}
