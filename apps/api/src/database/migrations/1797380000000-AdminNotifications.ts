import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lets `notification` hold the kind `admin` (ADR 0026, ADR 0030): what the administrator of the
 * instance did with the account of the recipient.
 *
 * - It is about the account and not about a household, so `household_id` may be null, and is exactly
 *   for this kind (`ck_notification_household_id`). Without a household the foreign key to
 *   `household_member` does not apply; the notification goes with the user.
 * - Fast on any instance: PostgreSQL checks the existing rows once, which all have a household.
 * - Reverting it deletes the notifications of this kind first, so the narrower rules fit.
 */
export class AdminNotifications1797380000000 implements MigrationInterface {
  name = 'AdminNotifications1797380000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE notification
        ALTER COLUMN household_id DROP NOT NULL,
        DROP CONSTRAINT ck_notification_kind,
        ADD CONSTRAINT ck_notification_kind CHECK (kind IN
          ('rateReminder', 'rateExecuted', 'goalDue', 'goalReached', 'accountAttention',
           'householdActivity', 'exemption80', 'admin')),
        ADD CONSTRAINT ck_notification_household_id
          CHECK ((kind = 'admin') = (household_id IS NULL))`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM notification WHERE kind = 'admin'`);
    await queryRunner.query(`
      ALTER TABLE notification
        DROP CONSTRAINT ck_notification_household_id,
        DROP CONSTRAINT ck_notification_kind,
        ADD CONSTRAINT ck_notification_kind CHECK (kind IN
          ('rateReminder', 'rateExecuted', 'goalDue', 'goalReached', 'accountAttention',
           'householdActivity', 'exemption80')),
        ALTER COLUMN household_id SET NOT NULL`);
  }
}
