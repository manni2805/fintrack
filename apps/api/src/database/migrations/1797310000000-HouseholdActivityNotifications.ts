import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lets `notification` hold the kind `householdActivity` (ADR 0026): someone joined, left or was
 * removed, or a role or “Can edit” changed.
 *
 * - Only `ck_notification_kind` changes; the dedupe key stays as it is, because each membership
 *   change is its own subject (ADR 0026).
 * - Fast on any instance: PostgreSQL checks the existing rows once, which hold only the older kinds.
 * - Reverting it deletes the household activity notifications first, so the narrower check fits.
 */
export class HouseholdActivityNotifications1797310000000 implements MigrationInterface {
  name = 'HouseholdActivityNotifications1797310000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE notification
        DROP CONSTRAINT ck_notification_kind,
        ADD CONSTRAINT ck_notification_kind CHECK (kind IN
          ('rateReminder', 'rateExecuted', 'goalDue', 'goalReached', 'accountAttention',
           'householdActivity'))`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM notification WHERE kind = 'householdActivity'`);
    await queryRunner.query(`
      ALTER TABLE notification
        DROP CONSTRAINT ck_notification_kind,
        ADD CONSTRAINT ck_notification_kind CHECK (kind IN
          ('rateReminder', 'rateExecuted', 'goalDue', 'goalReached', 'accountAttention'))`);
  }
}
