import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * App invitations and password reset tokens (data model: app_invitation, password_reset_token;
 * ADR 0010, ADR 0012). Both store only the SHA-256 of their token (32 bytes).
 *
 * - The status of an invitation is derived from `revoked_at`, `accepted_at` and `expires_at`; no
 *   status column that could disagree with them. Creator and invitee are kept as "deleted user"
 *   when their account goes (`ON DELETE SET NULL`).
 * - A user has at most one unused reset token (`uq_password_reset_token_user_id_unused`): a new
 *   token replaces the older unused one, so an old link can never be used again (ADR 0012). Tokens
 *   go with their user (`ON DELETE CASCADE`).
 */
export class InvitationsAndResetTokens1796900000000 implements MigrationInterface {
  name = 'InvitationsAndResetTokens1796900000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE app_invitation (
        id uuid NOT NULL,
        email citext NULL,
        token_hash bytea NOT NULL,
        created_by uuid NULL,
        created_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL,
        accepted_by uuid NULL,
        accepted_at timestamptz NULL,
        revoked_at timestamptz NULL,
        CONSTRAINT pk_app_invitation PRIMARY KEY (id),
        CONSTRAINT uq_app_invitation_token_hash UNIQUE (token_hash),
        CONSTRAINT ck_app_invitation_token_hash_length CHECK (octet_length(token_hash) = 32),
        CONSTRAINT ck_app_invitation_email_not_blank CHECK (btrim(email::text) <> ''),
        CONSTRAINT ck_app_invitation_expires_after_created CHECK (expires_at > created_at),
        CONSTRAINT fk_app_invitation_created_by FOREIGN KEY (created_by)
          REFERENCES app_user (id) ON DELETE SET NULL,
        CONSTRAINT fk_app_invitation_accepted_by FOREIGN KEY (accepted_by)
          REFERENCES app_user (id) ON DELETE SET NULL
      )`);

    await queryRunner.query(`
      CREATE TABLE password_reset_token (
        id uuid NOT NULL,
        user_id uuid NOT NULL,
        token_hash bytea NOT NULL,
        origin text NOT NULL,
        created_by uuid NULL,
        created_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL,
        used_at timestamptz NULL,
        CONSTRAINT pk_password_reset_token PRIMARY KEY (id),
        CONSTRAINT uq_password_reset_token_token_hash UNIQUE (token_hash),
        CONSTRAINT ck_password_reset_token_token_hash_length CHECK (octet_length(token_hash) = 32),
        CONSTRAINT ck_password_reset_token_origin CHECK (origin IN ('self', 'admin', 'cli')),
        CONSTRAINT ck_password_reset_token_expires_after_created CHECK (expires_at > created_at),
        CONSTRAINT fk_password_reset_token_user_id FOREIGN KEY (user_id)
          REFERENCES app_user (id) ON DELETE CASCADE,
        CONSTRAINT fk_password_reset_token_created_by FOREIGN KEY (created_by)
          REFERENCES app_user (id) ON DELETE SET NULL
      )`);
    // Also the index for the user's tokens: only unused ones are ever looked up by user.
    await queryRunner.query(
      `CREATE UNIQUE INDEX uq_password_reset_token_user_id_unused
         ON password_reset_token (user_id) WHERE used_at IS NULL`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE password_reset_token`);
    await queryRunner.query(`DROP TABLE app_invitation`);
  }
}
