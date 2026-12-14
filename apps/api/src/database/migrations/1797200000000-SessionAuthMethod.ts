import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * How a session started (ADR 0024, data model: user_session): `auth_method` – only `password` so
 * far, the OpenID Connect slice widens the check – and `mfa_verified_at`, the moment the second
 * factor was checked. Both belong to signed-in sessions only. Existing signed-in sessions can only
 * have started with the password and without a second factor.
 */
export class SessionAuthMethod1797200000000 implements MigrationInterface {
  name = 'SessionAuthMethod1797200000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE user_session
        ADD COLUMN auth_method text NULL,
        ADD COLUMN mfa_verified_at timestamptz NULL`);
    await queryRunner.query(
      `UPDATE user_session SET auth_method = 'password' WHERE user_id IS NOT NULL`,
    );
    await queryRunner.query(`
      ALTER TABLE user_session
        ADD CONSTRAINT ck_user_session_auth_method CHECK (auth_method IN ('password')),
        ADD CONSTRAINT ck_user_session_auth_method_with_user
          CHECK ((auth_method IS NULL) = (user_id IS NULL)),
        ADD CONSTRAINT ck_user_session_mfa_verified_with_user
          CHECK (mfa_verified_at IS NULL OR user_id IS NOT NULL)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE user_session
        DROP CONSTRAINT ck_user_session_mfa_verified_with_user,
        DROP CONSTRAINT ck_user_session_auth_method_with_user,
        DROP CONSTRAINT ck_user_session_auth_method`);
    await queryRunner.query(
      `ALTER TABLE user_session DROP COLUMN mfa_verified_at, DROP COLUMN auth_method`,
    );
  }
}
