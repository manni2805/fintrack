import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The accounts of a household, kept by hand (data model: account; ADR 0011).
 *
 * - `uq_account_household_id_id` is for the composite foreign keys of later tables (savings goals,
 *   usages): a row can then never point to an account of another household.
 * - An account goes with its household. Its owner and its creator are kept as "nobody" when their
 *   user account goes.
 * - `bank_key` is a key of the catalogue in `packages/shared`; the API checks it, so a new bank
 *   needs no migration.
 */
export class Accounts1797260000000 implements MigrationInterface {
  name = 'Accounts1797260000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE account (
        id uuid NOT NULL,
        household_id uuid NOT NULL,
        owner_id uuid NULL,
        name text NOT NULL,
        type text NOT NULL,
        bank_key text NULL,
        bank_name text NULL,
        balance_cents bigint NOT NULL,
        balance_updated_at timestamptz NOT NULL,
        attention_ignored_at timestamptz NULL,
        created_by uuid NULL,
        created_at timestamptz NOT NULL,
        CONSTRAINT pk_account PRIMARY KEY (id),
        CONSTRAINT uq_account_household_id_id UNIQUE (household_id, id),
        CONSTRAINT ck_account_name_length CHECK (char_length(name) BETWEEN 1 AND 60),
        CONSTRAINT ck_account_type
          CHECK (type IN ('checking', 'savings', 'depot', 'cash', 'other')),
        CONSTRAINT ck_account_bank_key_not_blank CHECK (btrim(bank_key) <> ''),
        CONSTRAINT ck_account_bank_name_length CHECK (char_length(bank_name) BETWEEN 1 AND 60),
        CONSTRAINT ck_account_one_bank CHECK (bank_key IS NULL OR bank_name IS NULL),
        CONSTRAINT ck_account_balance_cents_range
          CHECK (balance_cents BETWEEN -99999999999 AND 99999999999),
        CONSTRAINT fk_account_household_id FOREIGN KEY (household_id)
          REFERENCES household (id) ON DELETE CASCADE,
        CONSTRAINT fk_account_owner_id FOREIGN KEY (owner_id)
          REFERENCES app_user (id) ON DELETE SET NULL,
        CONSTRAINT fk_account_created_by FOREIGN KEY (created_by)
          REFERENCES app_user (id) ON DELETE SET NULL
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX uq_account_household_id_lower_name
         ON account (household_id, lower(name))`,
    );
    // The other foreign key, household_id, is the first column of both unique indexes.
    await queryRunner.query(`CREATE INDEX ix_account_owner_id ON account (owner_id)`);
    await queryRunner.query(`CREATE INDEX ix_account_created_by ON account (created_by)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE account`);
  }
}
