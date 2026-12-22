import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The time zone of a household (data model: `household.time_zone`; ADR 0032): which day is today
 * there.
 *
 * - Every household there is gets `Europe/Berlin`, the day that counted for all of them so far. A
 *   column with a constant default does not rewrite the table.
 * - The database checks only the length. Which names exist is known to the runtime of the API, and
 *   one it no longer knows must not make a row invalid.
 * - Reverting drops the choice: Berlin counts for every household again. No booking changes.
 */
export class HouseholdTimeZone1797450000000 implements MigrationInterface {
  name = 'HouseholdTimeZone1797450000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE household
        ADD COLUMN time_zone text NOT NULL DEFAULT 'Europe/Berlin',
        ADD CONSTRAINT ck_household_time_zone_length
          CHECK (char_length(time_zone) BETWEEN 1 AND 64)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE household
        DROP CONSTRAINT ck_household_time_zone_length,
        DROP COLUMN time_zone`);
  }
}
