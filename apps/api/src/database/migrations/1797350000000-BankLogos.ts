import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The bank logos a household has uploaded (data model: `bank_logo`; ADR 0029), one per bank.
 *
 * - `image` is the PNG the API has drawn, never the uploaded file. The checks refuse anything else
 *   at the last line: another format, or more than 128 × 128 pixels can need.
 * - `version` is a new random value with every upload, for the address and the `ETag`.
 * - `bank_key` is a key of the catalogue in `packages/shared`; the API checks it.
 * - A logo goes with its household and stays when the user who uploaded it goes.
 */
export class BankLogos1797350000000 implements MigrationInterface {
  name = 'BankLogos1797350000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE bank_logo (
        household_id uuid NOT NULL,
        bank_key text NOT NULL,
        image bytea NOT NULL,
        version uuid NOT NULL,
        uploaded_by uuid NULL,
        uploaded_at timestamptz NOT NULL,
        CONSTRAINT pk_bank_logo PRIMARY KEY (household_id, bank_key),
        CONSTRAINT ck_bank_logo_bank_key_not_blank CHECK (btrim(bank_key) <> ''),
        CONSTRAINT ck_bank_logo_image_png
          CHECK (substring(image FROM 1 FOR 8) = '\\x89504e470d0a1a0a'::bytea),
        CONSTRAINT ck_bank_logo_image_size CHECK (octet_length(image) <= 131072),
        CONSTRAINT fk_bank_logo_household_id FOREIGN KEY (household_id)
          REFERENCES household (id) ON DELETE CASCADE,
        CONSTRAINT fk_bank_logo_uploaded_by FOREIGN KEY (uploaded_by)
          REFERENCES app_user (id) ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX ix_bank_logo_uploaded_by ON bank_logo (uploaded_by)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE bank_logo`);
  }
}
