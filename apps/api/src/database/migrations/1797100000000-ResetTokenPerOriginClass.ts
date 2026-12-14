import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * One unused reset token per user **and origin class** (owner decision on PR 25, ADR 0012): a
 * link the user requested by mail (`self`) and a link the instance admin or the CLI issued
 * (`admin`, `cli`) no longer replace each other, so a stranger's "forgot password" request cannot
 * invalidate a link the admin handed out. Within a class a new link still replaces the older one,
 * and using any link still deletes all unused links of the user.
 */
export class ResetTokenPerOriginClass1797100000000 implements MigrationInterface {
  name = 'ResetTokenPerOriginClass1797100000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX uq_password_reset_token_user_id_unused`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX uq_password_reset_token_user_id_class_unused
         ON password_reset_token (user_id, (origin = 'self')) WHERE used_at IS NULL`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // The old index allows one unused token per user: the issued link wins over a mailed one.
    await queryRunner.query(
      `DELETE FROM password_reset_token t
        WHERE t.used_at IS NULL AND t.origin = 'self'
          AND EXISTS (SELECT 1 FROM password_reset_token o
                       WHERE o.user_id = t.user_id AND o.used_at IS NULL AND o.origin <> 'self')`,
    );
    await queryRunner.query(`DROP INDEX uq_password_reset_token_user_id_class_unused`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX uq_password_reset_token_user_id_unused
         ON password_reset_token (user_id) WHERE used_at IS NULL`,
    );
  }
}
