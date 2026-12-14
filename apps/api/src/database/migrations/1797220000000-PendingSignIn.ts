import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The state between the right password and the second factor (ADR 0024, data model: user_session):
 * a pre-session that knows which user is about to sign in (`pending_user_id`), what is missing
 * (`pending_purpose`: `verify` a code or `enrol` an authenticator) and how many codes were tried.
 * `user_id` stays null, so every guard treats it as signed out; the database refuses a row with
 * both. Going back deletes pending rows: those users sign in again.
 */
export class PendingSignIn1797220000000 implements MigrationInterface {
  name = 'PendingSignIn1797220000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE user_session
        ADD COLUMN pending_user_id uuid NULL,
        ADD COLUMN pending_purpose text NULL,
        ADD COLUMN pending_attempts smallint NOT NULL DEFAULT 0,
        ADD CONSTRAINT fk_user_session_pending_user_id FOREIGN KEY (pending_user_id)
          REFERENCES app_user (id) ON DELETE CASCADE,
        ADD CONSTRAINT ck_user_session_signed_in_or_pending
          CHECK (user_id IS NULL OR pending_user_id IS NULL),
        ADD CONSTRAINT ck_user_session_pending_purpose
          CHECK (pending_purpose IN ('verify', 'enrol')),
        ADD CONSTRAINT ck_user_session_pending_complete
          CHECK ((pending_user_id IS NULL) = (pending_purpose IS NULL))`);
    await queryRunner.query(
      `CREATE INDEX ix_user_session_pending_user_id ON user_session (pending_user_id)
        WHERE pending_user_id IS NOT NULL`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM user_session WHERE pending_user_id IS NOT NULL`);
    await queryRunner.query(`DROP INDEX ix_user_session_pending_user_id`);
    await queryRunner.query(`
      ALTER TABLE user_session
        DROP CONSTRAINT ck_user_session_pending_complete,
        DROP CONSTRAINT ck_user_session_pending_purpose,
        DROP CONSTRAINT ck_user_session_signed_in_or_pending,
        DROP CONSTRAINT fk_user_session_pending_user_id,
        DROP COLUMN pending_attempts,
        DROP COLUMN pending_purpose,
        DROP COLUMN pending_user_id`);
  }
}
