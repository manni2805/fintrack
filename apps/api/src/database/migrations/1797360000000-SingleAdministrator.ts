import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Exactly one administrator (data model: `instance_settings.admin_user_id`; ADR 0030) instead of a
 * flag on every user, which allowed several and none.
 *
 * - A set-up instance has an administrator (check), and that user cannot be deleted (foreign key
 *   without a delete action).
 * - The oldest user with the flag takes the role. Without one the migration stops: it cannot know
 *   who runs the instance, and guessing would hand the role to somebody.
 * - Reverting gives the flag back to the administrator. Others who had it before do not get it
 *   again; only SQL could set it for them.
 */
export class SingleAdministrator1797360000000 implements MigrationInterface {
  name = 'SingleAdministrator1797360000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE instance_settings
        ADD COLUMN admin_user_id uuid NULL,
        ADD CONSTRAINT fk_instance_settings_admin_user_id FOREIGN KEY (admin_user_id)
          REFERENCES app_user (id)`);

    const [admin] = (await queryRunner.query(
      `SELECT id FROM app_user WHERE is_instance_admin ORDER BY created_at, id LIMIT 1`,
    )) as { id: string }[];
    if (admin === undefined) {
      const [{ needed }] = (await queryRunner.query(
        `SELECT EXISTS (SELECT 1 FROM app_user)
             OR EXISTS (SELECT 1 FROM instance_settings WHERE setup_completed_at IS NOT NULL) AS needed`,
      )) as [{ needed: boolean }];
      if (needed) throw new Error(NO_ADMINISTRATOR);
    } else {
      const [, updated] = (await queryRunner.query(
        `UPDATE instance_settings SET admin_user_id = $1 WHERE id = 1`,
        [admin.id],
      )) as [unknown, number];
      // The API writes the row at its first start, before anybody can create a user.
      if (updated !== 1) {
        throw new Error(
          'instance_settings has no row to keep the administrator in. Start the version before once, then update again.',
        );
      }
    }

    await queryRunner.query(`
      ALTER TABLE instance_settings
        ADD CONSTRAINT ck_instance_settings_setup_has_admin
          CHECK (setup_completed_at IS NULL OR admin_user_id IS NOT NULL)`);
    await queryRunner.query(`ALTER TABLE app_user DROP COLUMN is_instance_admin`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE app_user ADD COLUMN is_instance_admin boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(`
      UPDATE app_user SET is_instance_admin = true
       WHERE id = (SELECT admin_user_id FROM instance_settings WHERE id = 1)`);
    await queryRunner.query(`
      ALTER TABLE instance_settings
        DROP CONSTRAINT ck_instance_settings_setup_has_admin,
        DROP COLUMN admin_user_id`);
  }
}

/** For the operator, who sees it in the log of the `migrate` service. Names nobody. */
const NO_ADMINISTRATOR = [
  'No user is the administrator of this FinTrack, and the migration does not choose one. Nothing was changed.',
  'Choose the person who runs it in the database, then start the update again:',
  "UPDATE app_user SET is_instance_admin = true WHERE email = '<their e-mail address>';",
  'How: docs/how-to/self-hosting/administrator-is-gone.md',
].join('\n');
