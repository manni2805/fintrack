import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The usages of the exemption orders (data model: `exemption_usage`; ADR 0002, ADR 0027) and the
 * notification kind `exemption80` (ADR 0026).
 *
 * - A usage belongs to the household of its order (always a private one, checked by the API) and
 *   goes with it. It refers to its order and to the optional account with composite keys, so it can
 *   never point into another household (ADR 0011).
 * - The order is kept while it has usages, also soft-deleted ones (`ON DELETE NO ACTION`): the API
 *   deletes an order only without active usages and purges the deleted ones first, in one
 *   transaction. Deleting the household removes both in the same statement.
 * - Deleting an account clears only `account_id` of its usages.
 * - Soft delete for Undo (`deleted_at`); the purge of deleted rows has an index of its own.
 * - `ck_notification_kind` also takes `exemption80`. Fast on any instance: the existing rows are
 *   checked once and hold only older kinds. Reverting deletes the `exemption80` notifications first.
 */
export class ExemptionUsages1797330000000 implements MigrationInterface {
  name = 'ExemptionUsages1797330000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE exemption_usage (
        id uuid NOT NULL,
        household_id uuid NOT NULL,
        order_id uuid NOT NULL,
        amount_cents bigint NOT NULL,
        usage_date date NOT NULL,
        note text NULL,
        account_id uuid NULL,
        created_by uuid NULL,
        created_at timestamptz NOT NULL,
        deleted_at timestamptz NULL,
        CONSTRAINT pk_exemption_usage PRIMARY KEY (id),
        CONSTRAINT ck_exemption_usage_amount_cents_range
          CHECK (amount_cents BETWEEN 1 AND 99999999999),
        CONSTRAINT ck_exemption_usage_usage_date_range
          CHECK (usage_date BETWEEN '2009-01-01' AND '2199-12-31'),
        CONSTRAINT ck_exemption_usage_note_length CHECK (char_length(note) BETWEEN 1 AND 140),
        CONSTRAINT fk_exemption_usage_household_id FOREIGN KEY (household_id)
          REFERENCES household (id) ON DELETE CASCADE,
        CONSTRAINT fk_exemption_usage_order_id FOREIGN KEY (household_id, order_id)
          REFERENCES exemption_order (household_id, id) ON DELETE NO ACTION,
        CONSTRAINT fk_exemption_usage_account_id FOREIGN KEY (household_id, account_id)
          REFERENCES account (household_id, id) ON DELETE SET NULL (account_id),
        CONSTRAINT fk_exemption_usage_created_by FOREIGN KEY (created_by)
          REFERENCES app_user (id) ON DELETE SET NULL
      )`);
    // The usages of an order, newest first (S10, S12), and the check of the order's key.
    await queryRunner.query(
      `CREATE INDEX ix_exemption_usage_household_id_order_id
         ON exemption_usage (household_id, order_id, usage_date DESC, created_at DESC, id DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX ix_exemption_usage_household_id_account_id
         ON exemption_usage (household_id, account_id)`,
    );
    await queryRunner.query(
      `CREATE INDEX ix_exemption_usage_created_by ON exemption_usage (created_by)`,
    );
    // The job that purges deleted usages.
    await queryRunner.query(
      `CREATE INDEX ix_exemption_usage_deleted_at ON exemption_usage (deleted_at)
         WHERE deleted_at IS NOT NULL`,
    );
    await queryRunner.query(`
      ALTER TABLE notification
        DROP CONSTRAINT ck_notification_kind,
        ADD CONSTRAINT ck_notification_kind CHECK (kind IN
          ('rateReminder', 'rateExecuted', 'goalDue', 'goalReached', 'accountAttention',
           'householdActivity', 'exemption80'))`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM notification WHERE kind = 'exemption80'`);
    await queryRunner.query(`
      ALTER TABLE notification
        DROP CONSTRAINT ck_notification_kind,
        ADD CONSTRAINT ck_notification_kind CHECK (kind IN
          ('rateReminder', 'rateExecuted', 'goalDue', 'goalReached', 'accountAttention',
           'householdActivity'))`);
    await queryRunner.query(`DROP TABLE exemption_usage`);
  }
}
