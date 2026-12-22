import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A note with which the administrator recognises an invitation (data model: `app_invitation`; B35).
 *
 * - Null for every invitation there is, and for those of the CLI.
 * - Personal data, for example a name: it goes with the row, 30 days after the invitation ended.
 * - Reverting drops the notes and keeps the invitations.
 */
export class AppInvitationNote1797390000000 implements MigrationInterface {
  name = 'AppInvitationNote1797390000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE app_invitation
        ADD COLUMN note text NULL,
        ADD CONSTRAINT ck_app_invitation_note_length CHECK (char_length(note) BETWEEN 1 AND 60)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE app_invitation
        DROP CONSTRAINT ck_app_invitation_note_length,
        DROP COLUMN note`);
  }
}
