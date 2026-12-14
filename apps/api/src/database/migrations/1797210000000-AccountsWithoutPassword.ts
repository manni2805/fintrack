import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Accounts without a password (ADR 0024, data model: app_user): the three password columns may be
 * NULL, all together or not at all. NULL means "sign-in with a password is impossible". Nothing
 * creates such an account yet; the OpenID Connect slice will. Going back fails while one exists,
 * because there is no password to put in its place.
 */
export class AccountsWithoutPassword1797210000000 implements MigrationInterface {
  name = 'AccountsWithoutPassword1797210000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE app_user
        ALTER COLUMN password_hash DROP NOT NULL,
        ALTER COLUMN password_pepper_id DROP NOT NULL,
        ALTER COLUMN password_changed_at DROP NOT NULL,
        ADD CONSTRAINT ck_app_user_password_complete
          CHECK (num_nulls(password_hash, password_pepper_id, password_changed_at) IN (0, 3))`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE app_user
        DROP CONSTRAINT ck_app_user_password_complete,
        ALTER COLUMN password_changed_at SET NOT NULL,
        ALTER COLUMN password_pepper_id SET NOT NULL,
        ALTER COLUMN password_hash SET NOT NULL`);
  }
}
