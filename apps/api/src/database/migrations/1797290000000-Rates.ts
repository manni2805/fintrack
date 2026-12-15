import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The savings rates of the goals and the link of a booking to the rate that made it (data model:
 * rate, booking; ADR 0011, ADR 0025).
 *
 * - `ck_rate_rhythm` accepts the shapes of `RepeatRule` except `none`, `ck_rate_end_rule` exactly
 *   those of `RateEndRule`. A missing key makes a comparison null, which a check constraint would let
 *   pass, hence the `coalesce`.
 * - `fk_booking_rate_id` clears only `rate_id` when its rate goes (PostgreSQL 15 or newer), never
 *   `household_id`; the booking stays as made by a rate.
 * - `uq_booking_rate_id_booking_date` books every date of a rate once. It counts deleted bookings
 *   too, so a date whose booking the user deleted is not booked again.
 * - Existing bookings were all made by hand; the new columns need no backfill.
 */
export class Rates1797290000000 implements MigrationInterface {
  name = 'Rates1797290000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE rate (
        id uuid NOT NULL,
        household_id uuid NOT NULL,
        goal_id uuid NOT NULL,
        amount_cents bigint NOT NULL,
        rhythm jsonb NOT NULL,
        start_date date NOT NULL,
        end_rule jsonb NOT NULL,
        executed_count int NOT NULL DEFAULT 0,
        last_run_on date NULL,
        status text NOT NULL DEFAULT 'active',
        ended_at date NULL,
        created_by uuid NULL,
        created_at timestamptz NOT NULL,
        CONSTRAINT pk_rate PRIMARY KEY (id),
        CONSTRAINT uq_rate_household_id_id UNIQUE (household_id, id),
        CONSTRAINT ck_rate_amount_cents_range CHECK (amount_cents BETWEEN 1 AND 99999999999),
        CONSTRAINT ck_rate_start_date_range
          CHECK (start_date BETWEEN '2000-01-01' AND '2199-12-31'),
        CONSTRAINT ck_rate_rhythm CHECK (coalesce(
          CASE
            WHEN jsonb_typeof(rhythm) <> 'object' THEN false
            WHEN rhythm ->> 'type' = 'custom' THEN
              rhythm - ARRAY['type', 'every', 'unit'] = '{}'
              AND jsonb_typeof(rhythm -> 'every') = 'number'
              AND rhythm ->> 'every' ~ '^[1-9][0-9]{0,2}$'
              AND rhythm ->> 'unit' IN ('day', 'week', 'month', 'year')
            ELSE
              rhythm ->> 'type' IN ('weekly', 'monthly', 'quarterly', 'halfyearly', 'yearly')
              AND rhythm - 'type' = '{}'
          END, false)),
        CONSTRAINT ck_rate_end_rule CHECK (coalesce(
          CASE
            WHEN jsonb_typeof(end_rule) <> 'object' THEN false
            WHEN end_rule ->> 'type' = 'date' THEN
              end_rule - ARRAY['type', 'date'] = '{}'
              AND jsonb_typeof(end_rule -> 'date') = 'string'
              AND end_rule ->> 'date' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
            WHEN end_rule ->> 'type' = 'count' THEN
              end_rule - ARRAY['type', 'count'] = '{}'
              AND jsonb_typeof(end_rule -> 'count') = 'number'
              AND end_rule ->> 'count' ~ '^[1-9][0-9]{0,2}$'
            ELSE
              end_rule ->> 'type' IN ('never', 'goal') AND end_rule - 'type' = '{}'
          END, false)),
        CONSTRAINT ck_rate_executed_count CHECK (executed_count >= 0),
        CONSTRAINT ck_rate_last_run_on_range
          CHECK (last_run_on BETWEEN '2000-01-01' AND '2199-12-31'),
        CONSTRAINT ck_rate_status CHECK (status IN ('active', 'ended')),
        CONSTRAINT ck_rate_ended_at CHECK ((status = 'ended') = (ended_at IS NOT NULL)),
        CONSTRAINT ck_rate_ended_at_range CHECK (ended_at BETWEEN '2000-01-01' AND '2199-12-31'),
        CONSTRAINT fk_rate_household_id FOREIGN KEY (household_id)
          REFERENCES household (id) ON DELETE CASCADE,
        CONSTRAINT fk_rate_goal_id FOREIGN KEY (household_id, goal_id)
          REFERENCES goal (household_id, id) ON DELETE CASCADE,
        CONSTRAINT fk_rate_created_by FOREIGN KEY (created_by)
          REFERENCES app_user (id) ON DELETE SET NULL
      )`);
    // The rates of a goal and the limit of active ones.
    await queryRunner.query(
      `CREATE INDEX ix_rate_household_id_goal_id ON rate (household_id, goal_id)`,
    );
    // The daily run reads the active rates of every household.
    await queryRunner.query(
      `CREATE INDEX ix_rate_status_active ON rate (household_id) WHERE status = 'active'`,
    );
    await queryRunner.query(`CREATE INDEX ix_rate_created_by ON rate (created_by)`);

    await queryRunner.query(`
      ALTER TABLE booking
        ADD COLUMN source text NOT NULL DEFAULT 'manual',
        ADD COLUMN rate_id uuid NULL,
        ADD CONSTRAINT ck_booking_source CHECK (source IN ('manual', 'rate')),
        ADD CONSTRAINT ck_booking_rate_id_source CHECK (rate_id IS NULL OR source = 'rate'),
        ADD CONSTRAINT fk_booking_rate_id FOREIGN KEY (household_id, rate_id)
          REFERENCES rate (household_id, id) ON DELETE SET NULL (rate_id)`);
    // Also the bookings of one rate, for the sum it has booked.
    await queryRunner.query(
      `CREATE UNIQUE INDEX uq_booking_rate_id_booking_date ON booking (rate_id, booking_date)
         WHERE rate_id IS NOT NULL`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // The index and the constraints go with their columns.
    await queryRunner.query(`ALTER TABLE booking DROP COLUMN rate_id, DROP COLUMN source`);
    await queryRunner.query(`DROP TABLE rate`);
  }
}
