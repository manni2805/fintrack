import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The savings goals of a household (data model: goal; ADR 0011). The columns of the cycle come with
 * the bookings.
 *
 * - `fk_goal_account_id` is composite: a goal can never use an account of another household. It has no
 *   action, so an account with goals cannot be deleted. PostgreSQL checks it at the end of the
 *   statement, when a deleted household has taken both the accounts and the goals with it.
 * - `uq_goal_household_id_id` is for the composite foreign keys of later tables (bookings, savings
 *   rates).
 * - `icon` is a name of `GOAL_ICONS` in `packages/shared`; the API checks it, so a new icon needs no
 *   migration.
 * - `ck_goal_repeat_rule` accepts exactly the shapes of `RepeatRule`. A missing key makes a
 *   comparison null, which a check constraint would let pass, hence the `coalesce`.
 */
export class Goals1797270000000 implements MigrationInterface {
  name = 'Goals1797270000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE goal (
        id uuid NOT NULL,
        household_id uuid NOT NULL,
        account_id uuid NOT NULL,
        name text NOT NULL,
        icon text NOT NULL,
        target_cents bigint NOT NULL,
        due_date date NULL,
        repeat_rule jsonb NOT NULL,
        created_by uuid NULL,
        created_at timestamptz NOT NULL,
        CONSTRAINT pk_goal PRIMARY KEY (id),
        CONSTRAINT uq_goal_household_id_id UNIQUE (household_id, id),
        CONSTRAINT ck_goal_name_length CHECK (char_length(name) BETWEEN 1 AND 60),
        CONSTRAINT ck_goal_icon_not_blank CHECK (btrim(icon) <> ''),
        CONSTRAINT ck_goal_target_cents_range CHECK (target_cents BETWEEN 1 AND 99999999999),
        CONSTRAINT ck_goal_due_date_range CHECK (due_date BETWEEN '2000-01-01' AND '2199-12-31'),
        CONSTRAINT ck_goal_repeat_rule CHECK (coalesce(
          CASE
            WHEN jsonb_typeof(repeat_rule) <> 'object' THEN false
            WHEN repeat_rule ->> 'type' = 'custom' THEN
              repeat_rule - ARRAY['type', 'every', 'unit'] = '{}'
              AND jsonb_typeof(repeat_rule -> 'every') = 'number'
              AND repeat_rule ->> 'every' ~ '^[1-9][0-9]{0,2}$'
              AND repeat_rule ->> 'unit' IN ('day', 'week', 'month', 'year')
            ELSE
              repeat_rule ->> 'type'
                IN ('none', 'weekly', 'monthly', 'quarterly', 'halfyearly', 'yearly')
              AND repeat_rule - 'type' = '{}'
          END, false)),
        CONSTRAINT fk_goal_household_id FOREIGN KEY (household_id)
          REFERENCES household (id) ON DELETE CASCADE,
        CONSTRAINT fk_goal_account_id FOREIGN KEY (household_id, account_id)
          REFERENCES account (household_id, id) ON DELETE NO ACTION,
        CONSTRAINT fk_goal_created_by FOREIGN KEY (created_by)
          REFERENCES app_user (id) ON DELETE SET NULL
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX uq_goal_household_id_lower_name ON goal (household_id, lower(name))`,
    );
    // The foreign key household_id is the first column of both unique indexes.
    await queryRunner.query(
      `CREATE INDEX ix_goal_household_id_account_id ON goal (household_id, account_id)`,
    );
    await queryRunner.query(`CREATE INDEX ix_goal_created_by ON goal (created_by)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE goal`);
  }
}
