import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The shares of tax exemption holders into other households (data model: `exemption_share`; ADR 0002,
 * ADR 0011, exception).
 *
 * - The one deliberate reference across households: `holder_id` is a plain foreign key, so the
 *   database cannot check who shares what with whom. The API does: only the managing user, only
 *   into a shared household they are a member of.
 * - A share goes with the household it leads into and with its holder, and so with the owning
 *   household. Deleting the user who shared it only clears `shared_by`.
 */
export class ExemptionShares1797340000000 implements MigrationInterface {
  name = 'ExemptionShares1797340000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE exemption_share (
        household_id uuid NOT NULL,
        holder_id uuid NOT NULL,
        shared_by uuid NULL,
        created_at timestamptz NOT NULL,
        CONSTRAINT pk_exemption_share PRIMARY KEY (household_id, holder_id),
        CONSTRAINT fk_exemption_share_household_id FOREIGN KEY (household_id)
          REFERENCES household (id) ON DELETE CASCADE,
        CONSTRAINT fk_exemption_share_holder_id FOREIGN KEY (holder_id)
          REFERENCES exemption_holder (id) ON DELETE CASCADE,
        CONSTRAINT fk_exemption_share_shared_by FOREIGN KEY (shared_by)
          REFERENCES app_user (id) ON DELETE SET NULL
      )`);
    // The households of a holder (B33) and the short paths that readers use.
    await queryRunner.query(
      `CREATE INDEX ix_exemption_share_holder_id ON exemption_share (holder_id)`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE exemption_share`);
  }
}
