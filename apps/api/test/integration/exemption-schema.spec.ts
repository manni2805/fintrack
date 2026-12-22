import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { createTestDatabase } from './support.js';

const TABLES = [
  'person',
  'exemption_holder',
  'exemption_allowance',
  'exemption_year',
  'exemption_year_person',
  'exemption_order',
  'exemption_usage',
  'exemption_share',
] as const;

/** The tables of the tax exemption (data model: tax exemption (E2)) and the rules of the database. */
describe('tax exemption schema', () => {
  let dataSource: DataSource;
  let counter = 0;

  beforeAll(async () => {
    dataSource = new DataSource(createDataSourceOptions(await createTestDatabase()));
    await dataSource.initialize();
    await dataSource.runMigrations({ transaction: 'each' });
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  const insertUser = async () => {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO app_user (id, name, email, password_hash, password_pepper_id, password_changed_at)
       VALUES ($1, 'Erika Musterfrau', $2, 'not-a-hash', 1, now())`,
      [id, `exemption-schema-${++counter}@example.org`],
    );
    return id;
  };
  const insertHousehold = async () => {
    const id = randomUUID();
    await dataSource.query(`INSERT INTO household (id, is_private) VALUES ($1, true)`, [id]);
    return id;
  };
  const insertPerson = async (
    householdId: string,
    values: { userId?: string | null; name?: string | null } = {},
  ) => {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO person (id, household_id, user_id, display_name, created_at)
       VALUES ($1, $2, $3, $4, now())`,
      [id, householdId, values.userId ?? null, values.name === undefined ? 'Kim' : values.name],
    );
    return id;
  };
  const insertHolder = async (householdId: string, personId: string, partnerId?: string) => {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO exemption_holder (id, household_id, person_id, partner_person_id, created_at)
       VALUES ($1, $2, $3, $4, now())`,
      [id, householdId, personId, partnerId ?? null],
    );
    return id;
  };
  /** A year with its persons in one transaction, as the service writes it. */
  const insertYear = async (
    householdId: string,
    holderId: string,
    taxYear: number,
    personIds: string[],
  ) => {
    const id = randomUUID();
    await dataSource.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO exemption_year (id, household_id, holder_id, tax_year, created_at)
         VALUES ($1, $2, $3, $4, now())`,
        [id, householdId, holderId, taxYear],
      );
      for (const personId of personIds) {
        await manager.query(
          `INSERT INTO exemption_year_person (household_id, exemption_year_id, person_id, tax_year)
           VALUES ($1, $2, $3, $4)`,
          [householdId, id, personId, taxYear],
        );
      }
    });
    return id;
  };
  const insertOrder = async (
    householdId: string,
    yearId: string,
    values: { bankKey?: string | null; bankName?: string | null; amountCents?: number } = {},
  ) => {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO exemption_order (id, household_id, exemption_year_id, bank_key, bank_name,
                                    amount_cents, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, now())`,
      [
        id,
        householdId,
        yearId,
        values.bankKey === undefined ? 'ing' : values.bankKey,
        values.bankName ?? null,
        values.amountCents ?? 50_000,
      ],
    );
    return id;
  };
  const insertAccount = async (householdId: string) => {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO account (id, household_id, name, type, balance_cents, balance_updated_at,
                            created_at)
       VALUES ($1, $2, $3, 'savings', 0, now(), now())`,
      [id, householdId, `Tagesgeld ${id}`],
    );
    return id;
  };
  const insertUsage = async (
    householdId: string,
    orderId: string,
    values: {
      amountCents?: number;
      usageDate?: string;
      note?: string | null;
      accountId?: string | null;
    } = {},
  ) => {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO exemption_usage (id, household_id, order_id, amount_cents, usage_date, note,
                                    account_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now())`,
      [
        id,
        householdId,
        orderId,
        values.amountCents ?? 1_000,
        values.usageDate ?? '2026-03-31',
        values.note ?? null,
        values.accountId ?? null,
      ],
    );
    return id;
  };
  const insertShare = (householdId: string, holderId: string, sharedBy: string | null = null) =>
    dataSource.query(
      `INSERT INTO exemption_share (household_id, holder_id, shared_by, created_at)
       VALUES ($1, $2, $3, now())`,
      [householdId, holderId, sharedBy],
    );
  const sharesOf = (holderId: string): Promise<unknown[]> =>
    dataSource.query('SELECT household_id, shared_by FROM exemption_share WHERE holder_id = $1', [
      holderId,
    ]);
  /** A household with one person, its single holder and a year of 2026. */
  const singleYear = async () => {
    const householdId = await insertHousehold();
    const personId = await insertPerson(householdId);
    const holderId = await insertHolder(householdId, personId);
    const yearId = await insertYear(householdId, holderId, 2026, [personId]);
    return { householdId, personId, holderId, yearId };
  };

  it('has the columns of the data model', async () => {
    const rows: { table_name: string; column: string }[] = await dataSource.query(
      `SELECT table_name, column_name || ' ' || data_type
                || CASE WHEN is_nullable = 'YES' THEN ' null' ELSE '' END AS column
         FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ANY($1)
        ORDER BY table_name, ordinal_position`,
      [TABLES],
    );
    const columns = (table: string) =>
      rows.filter((row) => row.table_name === table).map((row) => row.column);
    expect(Object.fromEntries(TABLES.map((table) => [table, columns(table)]))).toEqual({
      person: [
        'id uuid',
        'household_id uuid',
        'user_id uuid null',
        'display_name text null',
        'created_by uuid null',
        'created_at timestamp with time zone',
      ],
      exemption_holder: [
        'id uuid',
        'household_id uuid',
        'person_id uuid',
        'partner_person_id uuid null',
        'created_by uuid null',
        'created_at timestamp with time zone',
      ],
      exemption_allowance: ['tax_year integer', 'single_cents bigint', 'joint_cents bigint'],
      exemption_year: [
        'id uuid',
        'household_id uuid',
        'holder_id uuid',
        'tax_year integer',
        'rolled_over boolean',
        'created_at timestamp with time zone',
      ],
      exemption_year_person: [
        'household_id uuid',
        'exemption_year_id uuid',
        'person_id uuid',
        'tax_year integer',
      ],
      exemption_order: [
        'id uuid',
        'household_id uuid',
        'exemption_year_id uuid',
        'bank_key text null',
        'bank_name text null',
        'amount_cents bigint',
        'created_at timestamp with time zone',
      ],
      exemption_usage: [
        'id uuid',
        'household_id uuid',
        'order_id uuid',
        'amount_cents bigint',
        'usage_date date',
        'note text null',
        'account_id uuid null',
        'created_by uuid null',
        'created_at timestamp with time zone',
        'deleted_at timestamp with time zone null',
      ],
      exemption_share: [
        'household_id uuid',
        'holder_id uuid',
        'shared_by uuid null',
        'created_at timestamp with time zone',
      ],
    });
  });

  it('names every constraint, index and trigger', async () => {
    const rows: { name: string }[] = await dataSource.query(
      `SELECT conname AS name FROM pg_constraint
        WHERE conrelid = ANY($1::text[]::regclass[]) AND contype <> 'n'
       UNION SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = ANY($1::text[])
       UNION SELECT tgname FROM pg_trigger WHERE tgrelid = ANY($1::text[]::regclass[]) AND NOT tgisinternal
       ORDER BY name`,
      [TABLES],
    );
    expect(rows.map((row) => row.name)).toEqual([
      'ck_exemption_allowance_cents',
      'ck_exemption_allowance_tax_year',
      'ck_exemption_holder_two_persons',
      'ck_exemption_order_amount_cents_range',
      'ck_exemption_order_bank_key_not_blank',
      'ck_exemption_order_bank_name_length',
      'ck_exemption_order_one_bank',
      'ck_exemption_usage_amount_cents_range',
      'ck_exemption_usage_note_length',
      'ck_exemption_usage_usage_date_range',
      'ck_exemption_year_tax_year',
      'ck_person_display_name_length',
      'ck_person_named',
      'fk_exemption_holder_created_by',
      'fk_exemption_holder_household_id',
      'fk_exemption_holder_partner_person_id',
      'fk_exemption_holder_person_id',
      'fk_exemption_order_exemption_year_id',
      'fk_exemption_order_household_id',
      'fk_exemption_share_holder_id',
      'fk_exemption_share_household_id',
      'fk_exemption_share_shared_by',
      'fk_exemption_usage_account_id',
      'fk_exemption_usage_created_by',
      'fk_exemption_usage_household_id',
      'fk_exemption_usage_order_id',
      'fk_exemption_year_holder_id',
      'fk_exemption_year_household_id',
      'fk_exemption_year_person_exemption_year_id',
      'fk_exemption_year_person_household_id',
      'fk_exemption_year_person_person_id',
      'fk_person_created_by',
      'fk_person_household_id',
      'fk_person_user_id',
      'ix_exemption_holder_created_by',
      'ix_exemption_holder_household_id_partner_person_id',
      'ix_exemption_holder_household_id_person_id',
      'ix_exemption_order_household_id_exemption_year_id',
      'ix_exemption_share_holder_id',
      'ix_exemption_usage_created_by',
      'ix_exemption_usage_deleted_at',
      'ix_exemption_usage_household_id_account_id',
      'ix_exemption_usage_household_id_order_id',
      'ix_exemption_year_household_id_holder_id',
      'ix_exemption_year_household_id_tax_year',
      'ix_exemption_year_person_household_id_person_id',
      'ix_person_created_by',
      'ix_person_user_id',
      'pk_exemption_allowance',
      'pk_exemption_holder',
      'pk_exemption_order',
      'pk_exemption_share',
      'pk_exemption_usage',
      'pk_exemption_year',
      'pk_exemption_year_person',
      'pk_person',
      'tg_exemption_year_holder',
      'tg_exemption_year_person_holder',
      'uq_exemption_holder_household_id_id',
      'uq_exemption_holder_persons',
      'uq_exemption_order_exemption_year_id_bank',
      'uq_exemption_order_household_id_id',
      'uq_exemption_year_holder_id_tax_year',
      'uq_exemption_year_household_id_id',
      'uq_exemption_year_household_id_id_tax_year',
      'uq_exemption_year_person_person_id_tax_year',
      'uq_person_household_id_id',
      'uq_person_household_id_user_id',
    ]);
  });

  it('holds the allowances from 2009 and from 2023', async () => {
    expect(
      await dataSource.query(
        `SELECT tax_year, single_cents::int AS single, joint_cents::int AS joint
           FROM exemption_allowance ORDER BY tax_year`,
      ),
    ).toEqual([
      { tax_year: 2009, single: 80_100, joint: 160_200 },
      { tax_year: 2023, single: 100_000, joint: 200_000 },
    ]);
  });

  describe('person', () => {
    it('needs a name unless it is linked to a user', async () => {
      const householdId = await insertHousehold();
      await insertPerson(householdId, { userId: await insertUser(), name: null });
      await expect(insertPerson(householdId, { name: null })).rejects.toThrow(/ck_person_named/);
    });

    it.each([
      ['an empty name', ''],
      ['a name of 61 characters', 'x'.repeat(61)],
    ])('refuses %s', async (_, name) => {
      await expect(insertPerson(await insertHousehold(), { name })).rejects.toThrow(
        /ck_person_display_name_length/,
      );
    });

    it('links a user once per household, but in several households', async () => {
      const userId = await insertUser();
      const [first, second] = [await insertHousehold(), await insertHousehold()];
      await insertPerson(first, { userId });
      await expect(insertPerson(first, { userId })).rejects.toThrow(
        /uq_person_household_id_user_id/,
      );
      await insertPerson(second, { userId });
    });
  });

  describe('exemption_holder', () => {
    it('is one person or two different persons', async () => {
      const householdId = await insertHousehold();
      const person = await insertPerson(householdId);
      await expect(insertHolder(householdId, person, person)).rejects.toThrow(
        /ck_exemption_holder_two_persons/,
      );
    });

    it('exists once per set of persons, in any order', async () => {
      const householdId = await insertHousehold();
      const [a, b] = [await insertPerson(householdId), await insertPerson(householdId)];
      await insertHolder(householdId, a);
      await insertHolder(householdId, a, b);
      await insertHolder(householdId, b);
      await expect(insertHolder(householdId, a)).rejects.toThrow(/uq_exemption_holder_persons/);
      await expect(insertHolder(householdId, b, a)).rejects.toThrow(/uq_exemption_holder_persons/);
    });

    it('never refers to a person of another household', async () => {
      const [own, other] = [await insertHousehold(), await insertHousehold()];
      const [mine, foreign] = [await insertPerson(own), await insertPerson(other)];
      await expect(insertHolder(own, foreign)).rejects.toThrow(/fk_exemption_holder_person_id/);
      await expect(insertHolder(own, mine, foreign)).rejects.toThrow(
        /fk_exemption_holder_partner_person_id/,
      );
    });

    it('keeps a person with holders from being deleted', async () => {
      const householdId = await insertHousehold();
      const person = await insertPerson(householdId);
      await insertHolder(householdId, person);
      await expect(dataSource.query('DELETE FROM person WHERE id = $1', [person])).rejects.toThrow(
        /fk_exemption_holder_person_id/,
      );
    });
  });

  describe('exemption_year and its persons', () => {
    it('has one year per holder and tax year', async () => {
      const { householdId, personId, holderId } = await singleYear();
      await expect(insertYear(householdId, holderId, 2026, [personId])).rejects.toThrow(
        /uq_exemption_year_holder_id_tax_year/,
      );
    });

    it('gives a person one year per tax year, alone or as a couple', async () => {
      const { householdId, personId } = await singleYear();
      const partner = await insertPerson(householdId);
      const couple = await insertHolder(householdId, personId, partner);
      await expect(insertYear(householdId, couple, 2026, [personId, partner])).rejects.toThrow(
        /uq_exemption_year_person_person_id_tax_year/,
      );
      await insertYear(householdId, couple, 2027, [personId, partner]);
    });

    type Pick = (persons: { person: string; partner: string; third: string }) => string[];
    it.each<[string, Pick]>([
      ['no persons', () => []],
      ['a person missing', ({ person }) => [person]],
      ['another person', ({ person, third }) => [person, third]],
    ])('refuses a year with %s of its holder at the commit', async (_, persons) => {
      const householdId = await insertHousehold();
      const [person, partner, third] = [
        await insertPerson(householdId),
        await insertPerson(householdId),
        await insertPerson(householdId),
      ];
      const couple = await insertHolder(householdId, person, partner);
      await expect(
        insertYear(householdId, couple, 2026, persons({ person, partner, third })),
      ).rejects.toThrow(/do not match its holder/);
      expect(
        await dataSource.query('SELECT 1 FROM exemption_year WHERE holder_id = $1', [couple]),
      ).toEqual([]);
    });

    it('checks the persons again when the year moves to another holder', async () => {
      const { householdId, personId, yearId } = await singleYear();
      const partner = await insertPerson(householdId);
      const couple = await insertHolder(householdId, personId, partner);
      await expect(
        dataSource.query('UPDATE exemption_year SET holder_id = $2 WHERE id = $1', [
          yearId,
          couple,
        ]),
      ).rejects.toThrow(/do not match its holder/);
      await dataSource.transaction(async (manager) => {
        await manager.query('UPDATE exemption_year SET holder_id = $2 WHERE id = $1', [
          yearId,
          couple,
        ]);
        await manager.query(
          `INSERT INTO exemption_year_person (household_id, exemption_year_id, person_id, tax_year)
           VALUES ($1, $2, $3, 2026)`,
          [householdId, yearId, partner],
        );
      });
    });

    it('keeps the tax year of a person row equal to its year', async () => {
      const { personId } = await singleYear();
      await expect(
        dataSource.query('UPDATE exemption_year_person SET tax_year = 2025 WHERE person_id = $1', [
          personId,
        ]),
      ).rejects.toThrow(/fk_exemption_year_person_exemption_year_id/);
    });

    it('never refers to a holder or person of another household', async () => {
      const { personId, holderId } = await singleYear();
      const other = await insertHousehold();
      await expect(insertYear(other, holderId, 2025, [personId])).rejects.toThrow(
        /fk_exemption_year_holder_id/,
      );
    });

    it.each([2008, 2200])('refuses the tax year %i', async (taxYear) => {
      const householdId = await insertHousehold();
      const person = await insertPerson(householdId);
      const holder = await insertHolder(householdId, person);
      await expect(insertYear(householdId, holder, taxYear, [person])).rejects.toThrow(
        /ck_exemption_year_tax_year/,
      );
    });
  });

  describe('exemption_order', () => {
    it('has a bank once per year, an own name without regard to case', async () => {
      const { householdId, yearId } = await singleYear();
      await insertOrder(householdId, yearId, { bankKey: 'ing' });
      await expect(insertOrder(householdId, yearId, { bankKey: 'ing' })).rejects.toThrow(
        /uq_exemption_order_exemption_year_id_bank/,
      );
      await insertOrder(householdId, yearId, { bankKey: null, bankName: 'Meine Bank' });
      await expect(
        insertOrder(householdId, yearId, { bankKey: null, bankName: 'MEINE BANK' }),
      ).rejects.toThrow(/uq_exemption_order_exemption_year_id_bank/);
    });

    it.each<[string, Parameters<typeof insertOrder>[2], RegExp]>([
      ['no bank', { bankKey: null }, /ck_exemption_order_one_bank/],
      ['two banks', { bankKey: 'ing', bankName: 'ING' }, /ck_exemption_order_one_bank/],
      ['an empty bank key', { bankKey: ' ' }, /ck_exemption_order_bank_key_not_blank/],
      ['an empty bank name', { bankKey: null, bankName: '' }, /ck_exemption_order_bank_name/],
      ['an amount of 0', { amountCents: 0 }, /ck_exemption_order_amount_cents_range/],
    ])('refuses %s', async (_, values, constraint) => {
      const { householdId, yearId } = await singleYear();
      await expect(insertOrder(householdId, yearId, values)).rejects.toThrow(constraint);
    });

    it('never refers to a year of another household', async () => {
      const { yearId } = await singleYear();
      await expect(insertOrder(await insertHousehold(), yearId)).rejects.toThrow(
        /fk_exemption_order_exemption_year_id/,
      );
    });
  });

  describe('exemption_usage', () => {
    it.each<[string, Parameters<typeof insertUsage>[2], RegExp]>([
      ['an amount of 0', { amountCents: 0 }, /ck_exemption_usage_amount_cents_range/],
      [
        'an amount of 100 billion cents',
        { amountCents: 100_000_000_000 },
        /ck_exemption_usage_amount_cents_range/,
      ],
      ['an empty note', { note: '' }, /ck_exemption_usage_note_length/],
      ['a note of 141 characters', { note: 'x'.repeat(141) }, /ck_exemption_usage_note_length/],
      ['a day before 2009', { usageDate: '2008-12-31' }, /ck_exemption_usage_usage_date_range/],
    ])('refuses %s', async (_, values, constraint) => {
      const { householdId, yearId } = await singleYear();
      const order = await insertOrder(householdId, yearId);
      await expect(insertUsage(householdId, order, values)).rejects.toThrow(constraint);
    });

    it('never refers to an order or an account of another household', async () => {
      const [own, other] = [await singleYear(), await singleYear()];
      const foreignOrder = await insertOrder(other.householdId, other.yearId);
      await expect(insertUsage(own.householdId, foreignOrder)).rejects.toThrow(
        /fk_exemption_usage_order_id/,
      );
      const order = await insertOrder(own.householdId, own.yearId);
      const foreignAccount = await insertAccount(other.householdId);
      await expect(
        insertUsage(own.householdId, order, { accountId: foreignAccount }),
      ).rejects.toThrow(/fk_exemption_usage_account_id/);
    });

    it('keeps an order with usages, also deleted ones, from being deleted', async () => {
      const { householdId, yearId } = await singleYear();
      const order = await insertOrder(householdId, yearId);
      const usage = await insertUsage(householdId, order);
      await dataSource.query('UPDATE exemption_usage SET deleted_at = now() WHERE id = $1', [
        usage,
      ]);
      await expect(
        dataSource.query('DELETE FROM exemption_order WHERE id = $1', [order]),
      ).rejects.toThrow(/fk_exemption_usage_order_id/);
    });

    it('forgets only the account when the account goes', async () => {
      const { householdId, yearId } = await singleYear();
      const order = await insertOrder(householdId, yearId);
      const accountId = await insertAccount(householdId);
      const usage = await insertUsage(householdId, order, { accountId });
      await dataSource.query('DELETE FROM account WHERE id = $1', [accountId]);
      expect(
        await dataSource.query(
          'SELECT household_id, order_id, account_id FROM exemption_usage WHERE id = $1',
          [usage],
        ),
      ).toEqual([{ household_id: householdId, order_id: order, account_id: null }]);
    });
  });

  describe('shares', () => {
    it('shares a holder once per household, the one reference across households', async () => {
      const { holderId } = await singleYear();
      const other = await insertHousehold();
      await insertShare(other, holderId);
      await expect(insertShare(other, holderId)).rejects.toThrow(/pk_exemption_share/);
      await insertShare(await insertHousehold(), holderId);
      expect(await sharesOf(holderId)).toHaveLength(2);
      await expect(insertShare(other, randomUUID())).rejects.toThrow(
        /fk_exemption_share_holder_id/,
      );
      await expect(insertShare(randomUUID(), holderId)).rejects.toThrow(
        /fk_exemption_share_household_id/,
      );
    });

    it('goes with the household it is shared into, and the holder stays', async () => {
      const { holderId } = await singleYear();
      const other = await insertHousehold();
      await insertShare(other, holderId);
      await dataSource.query('DELETE FROM household WHERE id = $1', [other]);
      expect(await sharesOf(holderId)).toEqual([]);
      expect(
        await dataSource.query('SELECT 1 FROM exemption_holder WHERE id = $1', [holderId]),
      ).toHaveLength(1);
    });

    it('goes with the holder and with the owning household', async () => {
      const other = await insertHousehold();
      const [first, second] = [await singleYear(), await singleYear()];
      await insertShare(other, first.holderId);
      await insertShare(other, second.holderId);
      await dataSource.query('DELETE FROM exemption_holder WHERE id = $1', [first.holderId]);
      await dataSource.query('DELETE FROM household WHERE id = $1', [second.householdId]);
      expect(await sharesOf(first.holderId)).toEqual([]);
      expect(await sharesOf(second.holderId)).toEqual([]);
    });

    it('forgets who shared it when that user goes', async () => {
      const { holderId } = await singleYear();
      const other = await insertHousehold();
      const userId = await insertUser();
      await insertShare(other, holderId, userId);
      await dataSource.query('DELETE FROM app_user WHERE id = $1', [userId]);
      expect(await sharesOf(holderId)).toEqual([{ household_id: other, shared_by: null }]);
    });
  });

  it('goes with its household, all of it', async () => {
    const { householdId, personId, yearId } = await singleYear();
    const partner = await insertPerson(householdId, { userId: await insertUser(), name: null });
    const couple = await insertHolder(householdId, personId, partner);
    const joint = await insertYear(householdId, couple, 2025, [personId, partner]);
    const order = await insertOrder(householdId, yearId);
    await insertOrder(householdId, joint);
    await insertUsage(householdId, order, { accountId: await insertAccount(householdId) });
    await insertUsage(householdId, order, { note: 'Zinsen Q1' });
    await dataSource.query('DELETE FROM household WHERE id = $1', [householdId]);
    for (const table of TABLES.filter((name) => name !== 'exemption_allowance')) {
      expect([
        table,
        await dataSource.query(`SELECT 1 FROM ${table} WHERE household_id = $1`, [householdId]),
      ]).toEqual([table, []]);
    }
  });

  it('keeps the persons of other households when a linked user goes', async () => {
    const userId = await insertUser();
    const householdId = await insertHousehold();
    const person = await insertPerson(householdId, { userId, name: 'Sam' });
    await dataSource.query('DELETE FROM app_user WHERE id = $1', [userId]);
    expect(
      await dataSource.query('SELECT user_id, display_name FROM person WHERE id = $1', [person]),
    ).toEqual([{ user_id: null, display_name: 'Sam' }]);
  });
});
