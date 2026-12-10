import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Household invitations (data model: household_invitation; ADR 0010, ADR 0012). Like app
 * invitations they store only the SHA-256 of their token (32 bytes) and derive their status from
 * `revoked_at`, `accepted_at` and `expires_at`.
 *
 * - `via` is `email` (bound to `email`) or `link` (not bound, `email` is null); the database keeps
 *   the two consistent.
 * - The invitation goes with its household (`ON DELETE CASCADE`); creator and invitee are kept as
 *   "deleted user" when their account goes (`ON DELETE SET NULL`).
 * - "Never into a private household" is checked by the service (permission policy, ADR 0011).
 *
 * The household table already has its sharing switches (AuthFoundation); nothing else is missing.
 */
export class HouseholdInvitations1797000000000 implements MigrationInterface {
  name = 'HouseholdInvitations1797000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE household_invitation (
        id uuid NOT NULL,
        household_id uuid NOT NULL,
        email citext NULL,
        via text NOT NULL,
        token_hash bytea NOT NULL,
        can_edit boolean NOT NULL,
        created_by uuid NULL,
        created_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL,
        accepted_by uuid NULL,
        accepted_at timestamptz NULL,
        revoked_at timestamptz NULL,
        CONSTRAINT pk_household_invitation PRIMARY KEY (id),
        CONSTRAINT uq_household_invitation_token_hash UNIQUE (token_hash),
        CONSTRAINT ck_household_invitation_token_hash_length CHECK (octet_length(token_hash) = 32),
        CONSTRAINT ck_household_invitation_via CHECK (via IN ('email', 'link')),
        CONSTRAINT ck_household_invitation_email_matches_via
          CHECK ((via = 'email') = (email IS NOT NULL)),
        CONSTRAINT ck_household_invitation_email_not_blank CHECK (btrim(email::text) <> ''),
        CONSTRAINT ck_household_invitation_expires_after_created CHECK (expires_at > created_at),
        CONSTRAINT fk_household_invitation_household_id FOREIGN KEY (household_id)
          REFERENCES household (id) ON DELETE CASCADE,
        CONSTRAINT fk_household_invitation_created_by FOREIGN KEY (created_by)
          REFERENCES app_user (id) ON DELETE SET NULL,
        CONSTRAINT fk_household_invitation_accepted_by FOREIGN KEY (accepted_by)
          REFERENCES app_user (id) ON DELETE SET NULL
      )`);
    // The admin's list (newest first) and the cascade from household.
    await queryRunner.query(
      `CREATE INDEX ix_household_invitation_household_id_created_at
         ON household_invitation (household_id, created_at)`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE household_invitation`);
  }
}
