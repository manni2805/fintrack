import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The tax exemption, first part (data model: tax exemption (E2); ADR 0002, ADR 0027): persons,
 * holders, the allowance per tax year, exemption years with their persons, and orders. Usages and
 * shares come with later migrations.
 *
 * - Every table but `exemption_allowance` belongs to a household (always a private one, checked by
 *   the API) and goes with it. Children refer to their parents with composite keys, so nothing can
 *   point into another household (ADR 0011).
 * - The user's own person has no stored name (`display_name` null): the API shows the account's
 *   name. Every other person has one. Existing users get their own person here; new ones on sign-up.
 * - A holder is one person or a couple, once per set of persons (`least` / `greatest` ignore a null
 *   partner, so a single holder is the pair (person, person)).
 * - `exemption_year_person` lets the database keep a person to one year per tax year. A deferred
 *   constraint trigger checks at the commit that its rows are exactly the persons of the year's
 *   holder, also after a change of the assessment moved the year to another holder.
 * - `exemption_order.created_at` is not in the groundwork: it orders the list.
 */
export class TaxExemption1797320000000 implements MigrationInterface {
  name = 'TaxExemption1797320000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE person (
        id uuid NOT NULL,
        household_id uuid NOT NULL,
        user_id uuid NULL,
        display_name text NULL,
        created_by uuid NULL,
        created_at timestamptz NOT NULL,
        CONSTRAINT pk_person PRIMARY KEY (id),
        CONSTRAINT uq_person_household_id_id UNIQUE (household_id, id),
        CONSTRAINT ck_person_display_name_length CHECK (char_length(display_name) BETWEEN 1 AND 60),
        CONSTRAINT ck_person_named CHECK (user_id IS NOT NULL OR display_name IS NOT NULL),
        CONSTRAINT fk_person_household_id FOREIGN KEY (household_id)
          REFERENCES household (id) ON DELETE CASCADE,
        CONSTRAINT fk_person_user_id FOREIGN KEY (user_id)
          REFERENCES app_user (id) ON DELETE SET NULL,
        CONSTRAINT fk_person_created_by FOREIGN KEY (created_by)
          REFERENCES app_user (id) ON DELETE SET NULL
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX uq_person_household_id_user_id ON person (household_id, user_id)
         WHERE user_id IS NOT NULL`,
    );
    await queryRunner.query(`CREATE INDEX ix_person_user_id ON person (user_id)`);
    await queryRunner.query(`CREATE INDEX ix_person_created_by ON person (created_by)`);

    await queryRunner.query(`
      CREATE TABLE exemption_holder (
        id uuid NOT NULL,
        household_id uuid NOT NULL,
        person_id uuid NOT NULL,
        partner_person_id uuid NULL,
        created_by uuid NULL,
        created_at timestamptz NOT NULL,
        CONSTRAINT pk_exemption_holder PRIMARY KEY (id),
        CONSTRAINT uq_exemption_holder_household_id_id UNIQUE (household_id, id),
        CONSTRAINT ck_exemption_holder_two_persons
          CHECK (partner_person_id IS NULL OR partner_person_id <> person_id),
        CONSTRAINT fk_exemption_holder_household_id FOREIGN KEY (household_id)
          REFERENCES household (id) ON DELETE CASCADE,
        CONSTRAINT fk_exemption_holder_person_id FOREIGN KEY (household_id, person_id)
          REFERENCES person (household_id, id) ON DELETE NO ACTION,
        CONSTRAINT fk_exemption_holder_partner_person_id FOREIGN KEY (household_id, partner_person_id)
          REFERENCES person (household_id, id) ON DELETE NO ACTION,
        CONSTRAINT fk_exemption_holder_created_by FOREIGN KEY (created_by)
          REFERENCES app_user (id) ON DELETE SET NULL
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX uq_exemption_holder_persons ON exemption_holder
         (household_id, least(person_id, partner_person_id), greatest(person_id, partner_person_id))`,
    );
    await queryRunner.query(
      `CREATE INDEX ix_exemption_holder_household_id_person_id
         ON exemption_holder (household_id, person_id)`,
    );
    await queryRunner.query(
      `CREATE INDEX ix_exemption_holder_household_id_partner_person_id
         ON exemption_holder (household_id, partner_person_id)`,
    );
    await queryRunner.query(
      `CREATE INDEX ix_exemption_holder_created_by ON exemption_holder (created_by)`,
    );

    await queryRunner.query(`
      CREATE TABLE exemption_allowance (
        tax_year integer NOT NULL,
        single_cents bigint NOT NULL,
        joint_cents bigint NOT NULL,
        CONSTRAINT pk_exemption_allowance PRIMARY KEY (tax_year),
        CONSTRAINT ck_exemption_allowance_tax_year CHECK (tax_year BETWEEN 2009 AND 2199),
        CONSTRAINT ck_exemption_allowance_cents
          CHECK (single_cents > 0 AND joint_cents >= single_cents AND joint_cents <= 99999999999)
      )`);
    await queryRunner.query(
      `INSERT INTO exemption_allowance (tax_year, single_cents, joint_cents)
       VALUES (2009, 80100, 160200), (2023, 100000, 200000)`,
    );

    await queryRunner.query(`
      CREATE TABLE exemption_year (
        id uuid NOT NULL,
        household_id uuid NOT NULL,
        holder_id uuid NOT NULL,
        tax_year integer NOT NULL,
        rolled_over boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL,
        CONSTRAINT pk_exemption_year PRIMARY KEY (id),
        CONSTRAINT uq_exemption_year_household_id_id UNIQUE (household_id, id),
        CONSTRAINT uq_exemption_year_household_id_id_tax_year UNIQUE (household_id, id, tax_year),
        CONSTRAINT uq_exemption_year_holder_id_tax_year UNIQUE (holder_id, tax_year),
        CONSTRAINT ck_exemption_year_tax_year CHECK (tax_year BETWEEN 2009 AND 2199),
        CONSTRAINT fk_exemption_year_household_id FOREIGN KEY (household_id)
          REFERENCES household (id) ON DELETE CASCADE,
        CONSTRAINT fk_exemption_year_holder_id FOREIGN KEY (household_id, holder_id)
          REFERENCES exemption_holder (household_id, id) ON DELETE CASCADE
      )`);
    await queryRunner.query(
      `CREATE INDEX ix_exemption_year_household_id_holder_id
         ON exemption_year (household_id, holder_id)`,
    );
    await queryRunner.query(
      `CREATE INDEX ix_exemption_year_household_id_tax_year
         ON exemption_year (household_id, tax_year)`,
    );

    await queryRunner.query(`
      CREATE TABLE exemption_year_person (
        household_id uuid NOT NULL,
        exemption_year_id uuid NOT NULL,
        person_id uuid NOT NULL,
        tax_year integer NOT NULL,
        CONSTRAINT pk_exemption_year_person PRIMARY KEY (exemption_year_id, person_id),
        CONSTRAINT uq_exemption_year_person_person_id_tax_year UNIQUE (person_id, tax_year),
        CONSTRAINT fk_exemption_year_person_household_id FOREIGN KEY (household_id)
          REFERENCES household (id) ON DELETE CASCADE,
        CONSTRAINT fk_exemption_year_person_exemption_year_id
          FOREIGN KEY (household_id, exemption_year_id, tax_year)
          REFERENCES exemption_year (household_id, id, tax_year) ON DELETE CASCADE,
        CONSTRAINT fk_exemption_year_person_person_id FOREIGN KEY (household_id, person_id)
          REFERENCES person (household_id, id) ON DELETE NO ACTION
      )`);
    await queryRunner.query(
      `CREATE INDEX ix_exemption_year_person_household_id_person_id
         ON exemption_year_person (household_id, person_id)`,
    );
    // The rows of a year are exactly the persons of its holder. Checked at the commit, so the service
    // can write the year and its persons, or move the year to another holder, in any order.
    await queryRunner.query(`
      CREATE FUNCTION exemption_year_persons_match_holder() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        year_ids uuid[];
      BEGIN
        IF TG_TABLE_NAME = 'exemption_year' THEN
          year_ids := ARRAY[NEW.id];
        ELSIF TG_OP = 'INSERT' THEN
          year_ids := ARRAY[NEW.exemption_year_id];
        ELSIF TG_OP = 'DELETE' THEN
          year_ids := ARRAY[OLD.exemption_year_id];
        ELSE
          year_ids := ARRAY[OLD.exemption_year_id, NEW.exemption_year_id];
        END IF;
        IF EXISTS (
          SELECT 1
            FROM exemption_year y
            JOIN exemption_holder h ON h.id = y.holder_id
           WHERE y.id = ANY(year_ids)
             AND ARRAY(SELECT p.person_id FROM exemption_year_person p
                        WHERE p.exemption_year_id = y.id ORDER BY p.person_id)
                 IS DISTINCT FROM
                 ARRAY(SELECT x FROM unnest(ARRAY[h.person_id, h.partner_person_id]) AS x
                        WHERE x IS NOT NULL ORDER BY x)
        ) THEN
          RAISE EXCEPTION 'the persons of an exemption year do not match its holder'
            USING ERRCODE = 'check_violation', CONSTRAINT = 'tg_exemption_year_person_holder';
        END IF;
        RETURN NULL;
      END;
      $$`);
    await queryRunner.query(
      `CREATE CONSTRAINT TRIGGER tg_exemption_year_person_holder
         AFTER INSERT OR UPDATE OR DELETE ON exemption_year_person
         DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
         EXECUTE FUNCTION exemption_year_persons_match_holder()`,
    );
    await queryRunner.query(
      `CREATE CONSTRAINT TRIGGER tg_exemption_year_holder
         AFTER INSERT OR UPDATE OF holder_id ON exemption_year
         DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
         EXECUTE FUNCTION exemption_year_persons_match_holder()`,
    );

    await queryRunner.query(`
      CREATE TABLE exemption_order (
        id uuid NOT NULL,
        household_id uuid NOT NULL,
        exemption_year_id uuid NOT NULL,
        bank_key text NULL,
        bank_name text NULL,
        amount_cents bigint NOT NULL,
        created_at timestamptz NOT NULL,
        CONSTRAINT pk_exemption_order PRIMARY KEY (id),
        CONSTRAINT uq_exemption_order_household_id_id UNIQUE (household_id, id),
        CONSTRAINT ck_exemption_order_bank_key_not_blank CHECK (btrim(bank_key) <> ''),
        CONSTRAINT ck_exemption_order_bank_name_length
          CHECK (char_length(bank_name) BETWEEN 1 AND 60),
        CONSTRAINT ck_exemption_order_one_bank CHECK ((bank_key IS NULL) <> (bank_name IS NULL)),
        CONSTRAINT ck_exemption_order_amount_cents_range
          CHECK (amount_cents BETWEEN 1 AND 99999999999),
        CONSTRAINT fk_exemption_order_household_id FOREIGN KEY (household_id)
          REFERENCES household (id) ON DELETE CASCADE,
        CONSTRAINT fk_exemption_order_exemption_year_id FOREIGN KEY (household_id, exemption_year_id)
          REFERENCES exemption_year (household_id, id) ON DELETE CASCADE
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX uq_exemption_order_exemption_year_id_bank
         ON exemption_order (exemption_year_id, coalesce(bank_key, lower(bank_name)))`,
    );
    await queryRunner.query(
      `CREATE INDEX ix_exemption_order_household_id_exemption_year_id
         ON exemption_order (household_id, exemption_year_id)`,
    );

    // Every existing user's own person, in their private household, as if made on sign-up: a UUID v7
    // of the time of the sign-up (the random bits of gen_random_uuid() with version 7).
    await queryRunner.query(`
      INSERT INTO person (id, household_id, user_id, display_name, created_by, created_at)
      SELECT encode(set_bit(set_bit(overlay(uuid_send(gen_random_uuid())
                      PLACING substring(int8send(floor(extract(epoch FROM u.created_at) * 1000)::bigint)
                                        FROM 3)
                      FROM 1 FOR 6), 52, 1), 53, 1), 'hex')::uuid,
             m.household_id, u.id, NULL, u.id, u.created_at
        FROM app_user u
        JOIN household_member m ON m.user_id = u.id
        JOIN household h ON h.id = m.household_id AND h.is_private`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE exemption_order`);
    await queryRunner.query(`DROP TABLE exemption_year_person`);
    await queryRunner.query(`DROP TABLE exemption_year`);
    await queryRunner.query(`DROP FUNCTION exemption_year_persons_match_holder()`);
    await queryRunner.query(`DROP TABLE exemption_allowance`);
    await queryRunner.query(`DROP TABLE exemption_holder`);
    await queryRunner.query(`DROP TABLE person`);
  }
}
