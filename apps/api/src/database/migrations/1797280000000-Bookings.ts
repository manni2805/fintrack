import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Deposits and withdrawals of the savings goals, and the cycles of a repeating goal (data model:
 * goal, goal_cycle, booking; ADR 0011).
 *
 * - `goal.due_anchor` is the due date as the user last chose it, and `due_chosen_cycle_no` the cycle
 *   in which they last chose the due date or the rhythm. `due_date` moves on with every payout and is
 *   counted from the anchor. An existing goal is in its first cycle, with its due date as the anchor.
 * - `goal_cycle.payout_booking_id` is the withdrawal that completed the cycle. Without an action it
 *   also stops the deletion of that booking. PostgreSQL checks it at the end of the statement, when a
 *   deleted goal or household has taken both with it.
 * - The saved amount is not stored: it is the sum of the bookings of the current cycle.
 */
export class Bookings1797280000000 implements MigrationInterface {
  name = 'Bookings1797280000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE goal
        ADD COLUMN cycle_no int NOT NULL DEFAULT 1,
        ADD COLUMN due_anchor date NULL,
        ADD COLUMN due_chosen_cycle_no int NOT NULL DEFAULT 1`);
    await queryRunner.query(`UPDATE goal SET due_anchor = due_date`);
    await queryRunner.query(`
      ALTER TABLE goal
        ADD CONSTRAINT ck_goal_cycle_no CHECK (cycle_no >= 1),
        ADD CONSTRAINT ck_goal_due_anchor_range
          CHECK (due_anchor BETWEEN '2000-01-01' AND '2199-12-31'),
        ADD CONSTRAINT ck_goal_due_anchor
          CHECK (due_date IS NULL OR (due_anchor IS NOT NULL AND due_anchor <= due_date)),
        ADD CONSTRAINT ck_goal_due_chosen_cycle_no
          CHECK (due_chosen_cycle_no BETWEEN 1 AND cycle_no)`);

    await queryRunner.query(`
      CREATE TABLE booking (
        id uuid NOT NULL,
        household_id uuid NOT NULL,
        goal_id uuid NOT NULL,
        cycle_no int NOT NULL,
        type text NOT NULL,
        amount_cents bigint NOT NULL,
        booking_date date NOT NULL,
        note text NULL,
        created_by uuid NULL,
        created_at timestamptz NOT NULL,
        edited_at timestamptz NULL,
        deleted_at timestamptz NULL,
        CONSTRAINT pk_booking PRIMARY KEY (id),
        CONSTRAINT uq_booking_household_id_id UNIQUE (household_id, id),
        CONSTRAINT ck_booking_cycle_no CHECK (cycle_no >= 1),
        CONSTRAINT ck_booking_type CHECK (type IN ('in', 'out')),
        CONSTRAINT ck_booking_amount_cents_range CHECK (amount_cents BETWEEN 1 AND 99999999999),
        CONSTRAINT ck_booking_booking_date_range
          CHECK (booking_date BETWEEN '2000-01-01' AND '2199-12-31'),
        CONSTRAINT ck_booking_note_length CHECK (char_length(note) BETWEEN 1 AND 140),
        CONSTRAINT fk_booking_household_id FOREIGN KEY (household_id)
          REFERENCES household (id) ON DELETE CASCADE,
        CONSTRAINT fk_booking_goal_id FOREIGN KEY (household_id, goal_id)
          REFERENCES goal (household_id, id) ON DELETE CASCADE,
        CONSTRAINT fk_booking_created_by FOREIGN KEY (created_by)
          REFERENCES app_user (id) ON DELETE SET NULL
      )`);
    // The list of a household, newest first.
    await queryRunner.query(
      `CREATE INDEX ix_booking_household_id_booking_date
         ON booking (household_id, booking_date DESC, created_at DESC, id DESC)
         WHERE deleted_at IS NULL`,
    );
    // The saved amount of a goal.
    await queryRunner.query(
      `CREATE INDEX ix_booking_household_id_goal_id_cycle_no
         ON booking (household_id, goal_id, cycle_no)`,
    );
    await queryRunner.query(`CREATE INDEX ix_booking_created_by ON booking (created_by)`);
    // The job that purges deleted bookings.
    await queryRunner.query(
      `CREATE INDEX ix_booking_deleted_at ON booking (deleted_at) WHERE deleted_at IS NOT NULL`,
    );

    await queryRunner.query(`
      CREATE TABLE goal_cycle (
        goal_id uuid NOT NULL,
        cycle_no int NOT NULL,
        household_id uuid NOT NULL,
        due_date date NULL,
        paid_out_cents bigint NOT NULL,
        ended_on date NOT NULL,
        payout_booking_id uuid NOT NULL,
        CONSTRAINT pk_goal_cycle PRIMARY KEY (goal_id, cycle_no),
        CONSTRAINT uq_goal_cycle_household_id_payout_booking_id
          UNIQUE (household_id, payout_booking_id),
        CONSTRAINT ck_goal_cycle_cycle_no CHECK (cycle_no >= 1),
        CONSTRAINT ck_goal_cycle_due_date_range
          CHECK (due_date BETWEEN '2000-01-01' AND '2199-12-31'),
        CONSTRAINT ck_goal_cycle_paid_out_cents_positive CHECK (paid_out_cents >= 1),
        CONSTRAINT ck_goal_cycle_ended_on_range
          CHECK (ended_on BETWEEN '2000-01-01' AND '2199-12-31'),
        CONSTRAINT fk_goal_cycle_household_id FOREIGN KEY (household_id)
          REFERENCES household (id) ON DELETE CASCADE,
        CONSTRAINT fk_goal_cycle_goal_id FOREIGN KEY (household_id, goal_id)
          REFERENCES goal (household_id, id) ON DELETE CASCADE,
        CONSTRAINT fk_goal_cycle_payout_booking_id FOREIGN KEY (household_id, payout_booking_id)
          REFERENCES booking (household_id, id) ON DELETE NO ACTION
      )`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE goal_cycle`);
    await queryRunner.query(`DROP TABLE booking`);
    // The check constraints go with their columns. A due date that a payout has moved stays.
    await queryRunner.query(`
      ALTER TABLE goal
        DROP COLUMN due_chosen_cycle_no,
        DROP COLUMN due_anchor,
        DROP COLUMN cycle_no`);
  }
}
