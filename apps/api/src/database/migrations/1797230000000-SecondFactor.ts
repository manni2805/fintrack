import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The second factor of local accounts (ADR 0024, data model: user_totp, user_recovery_code).
 *
 * - One authenticator per user. `confirmed_at` is null until the first right code; only a
 *   confirmed one counts. `last_step` is the last accepted 30-second step: it and older ones are
 *   refused, so a code works once.
 * - `secret` is encrypted (nonce, ciphertext and tag: 48 bytes) with a key from the pepper named by
 *   `secret_pepper_id`. The `replacement_*` columns hold a new authenticator until its first right
 *   code, while the old one stays valid.
 * - Recovery codes are stored as SHA-256 and kept after use, so the number left can be shown.
 */
export class SecondFactor1797230000000 implements MigrationInterface {
  name = 'SecondFactor1797230000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE user_totp (
        user_id uuid NOT NULL,
        secret bytea NOT NULL,
        secret_pepper_id smallint NOT NULL,
        created_at timestamptz NOT NULL,
        confirmed_at timestamptz NULL,
        last_step integer NULL,
        replacement_secret bytea NULL,
        replacement_pepper_id smallint NULL,
        replacement_created_at timestamptz NULL,
        CONSTRAINT pk_user_totp PRIMARY KEY (user_id),
        CONSTRAINT fk_user_totp_user_id FOREIGN KEY (user_id)
          REFERENCES app_user (id) ON DELETE CASCADE,
        CONSTRAINT ck_user_totp_secret_length
          CHECK (octet_length(secret) = 48 AND octet_length(replacement_secret) = 48),
        CONSTRAINT ck_user_totp_secret_pepper_id
          CHECK (secret_pepper_id > 0 AND replacement_pepper_id > 0),
        CONSTRAINT ck_user_totp_confirmed_with_step
          CHECK ((confirmed_at IS NULL) = (last_step IS NULL)),
        CONSTRAINT ck_user_totp_replacement_complete
          CHECK (num_nulls(replacement_secret, replacement_pepper_id, replacement_created_at)
                 IN (0, 3)),
        CONSTRAINT ck_user_totp_replacement_of_confirmed
          CHECK (replacement_secret IS NULL OR confirmed_at IS NOT NULL)
      )`);
    await queryRunner.query(`
      CREATE TABLE user_recovery_code (
        id uuid NOT NULL,
        user_id uuid NOT NULL,
        code_hash bytea NOT NULL,
        created_at timestamptz NOT NULL,
        used_at timestamptz NULL,
        CONSTRAINT pk_user_recovery_code PRIMARY KEY (id),
        CONSTRAINT uq_user_recovery_code_user_id_code_hash UNIQUE (user_id, code_hash),
        CONSTRAINT ck_user_recovery_code_code_hash_length CHECK (octet_length(code_hash) = 32),
        CONSTRAINT fk_user_recovery_code_user_id FOREIGN KEY (user_id)
          REFERENCES app_user (id) ON DELETE CASCADE
      )`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE user_recovery_code`);
    await queryRunner.query(`DROP TABLE user_totp`);
  }
}
