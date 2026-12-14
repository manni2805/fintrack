import { randomUUID } from 'node:crypto';
import { ACCOUNT_TYPES, MAX_BALANCE_CENTS, MIN_BALANCE_CENTS } from '@fintrack/shared';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Account } from '../../src/accounts/account.entity.js';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { createTestDatabase } from './support.js';

/** The table of accounts (data model: account): columns, names and the rules of the database. */
describe('account schema', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = new DataSource(createDataSourceOptions(await createTestDatabase()));
    await dataSource.initialize();
    await dataSource.runMigrations({ transaction: 'each' });
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  let counter = 0;
  const insertUser = async () => {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO app_user (id, name, email, password_hash, password_pepper_id, password_changed_at)
       VALUES ($1, 'Erika Musterfrau', $2, 'not-a-hash', 1, now())`,
      [id, `account-schema-${++counter}@example.org`],
    );
    return id;
  };

  const insertHousehold = async () => {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO household (id, name, is_private) VALUES ($1, 'Wir zwei', false)`,
      [id],
    );
    return id;
  };

  const insertAccount = async (householdId: string, values: Partial<Account> = {}) => {
    const id = values.id ?? randomUUID();
    await dataSource.getRepository(Account).insert({
      id,
      householdId,
      ownerId: null,
      name: `Konto ${++counter}`,
      type: 'checking',
      bankKey: null,
      bankName: null,
      balanceCents: 0,
      balanceUpdatedAt: new Date('2026-12-01T08:00:00Z'),
      attentionIgnoredAt: null,
      createdBy: null,
      createdAt: new Date('2026-12-01T08:00:00Z'),
      ...values,
    });
    return id;
  };

  it('has the columns of the data model', async () => {
    const rows: { column_name: string; data_type: string; is_nullable: string }[] =
      await dataSource.query(
        `SELECT column_name, data_type, is_nullable FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'account' ORDER BY ordinal_position`,
      );
    expect(
      rows.map(
        (row) => `${row.column_name} ${row.data_type}${row.is_nullable === 'YES' ? ' null' : ''}`,
      ),
    ).toEqual([
      'id uuid',
      'household_id uuid',
      'owner_id uuid null',
      'name text',
      'type text',
      'bank_key text null',
      'bank_name text null',
      'balance_cents bigint',
      'balance_updated_at timestamp with time zone',
      'attention_ignored_at timestamp with time zone null',
      'created_by uuid null',
      'created_at timestamp with time zone',
    ]);
  });

  it('names every constraint and index', async () => {
    const rows: { name: string }[] = await dataSource.query(
      `SELECT conname AS name FROM pg_constraint
        WHERE conrelid = 'account'::regclass AND contype <> 'n'
       UNION SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'account'
       ORDER BY name`,
    );
    expect(rows.map((row) => row.name)).toEqual([
      'ck_account_balance_cents_range',
      'ck_account_bank_key_not_blank',
      'ck_account_bank_name_length',
      'ck_account_name_length',
      'ck_account_one_bank',
      'ck_account_type',
      'fk_account_created_by',
      'fk_account_household_id',
      'fk_account_owner_id',
      'ix_account_created_by',
      'ix_account_owner_id',
      'pk_account',
      'uq_account_household_id_id',
      'uq_account_household_id_lower_name',
    ]);
  });

  it('keeps a name once per household, without regard to case', async () => {
    const [first, second] = [await insertHousehold(), await insertHousehold()];
    await insertAccount(first, { name: 'Girokonto' });
    await expect(insertAccount(first, { name: 'GIROKONTO' })).rejects.toThrow(
      /uq_account_household_id_lower_name/,
    );
    await insertAccount(second, { name: 'girokonto' });
  });

  it.each<[string, Partial<Account>, RegExp]>([
    ['an empty name', { name: '' }, /ck_account_name_length/],
    ['a name of 61 characters', { name: 'x'.repeat(61) }, /ck_account_name_length/],
    ['an unknown type', { type: 'giro' as never }, /ck_account_type/],
    ['an empty bank key', { bankKey: '' as never }, /ck_account_bank_key_not_blank/],
    ['an empty bank name', { bankName: '' }, /ck_account_bank_name_length/],
    ['a bank name of 61 characters', { bankName: 'x'.repeat(61) }, /ck_account_bank_name_length/],
    ['two banks', { bankKey: 'ing', bankName: 'Meine Bank' }, /ck_account_one_bank/],
    ['too much', { balanceCents: MAX_BALANCE_CENTS + 1 }, /ck_account_balance_cents_range/],
    ['too little', { balanceCents: MIN_BALANCE_CENTS - 1 }, /ck_account_balance_cents_range/],
  ])('refuses %s', async (_, values, constraint) => {
    await expect(insertAccount(await insertHousehold(), values)).rejects.toThrow(constraint);
  });

  it('accepts every type, the limits of the balance and reads the balance as a number', async () => {
    const householdId = await insertHousehold();
    for (const type of ACCOUNT_TYPES) await insertAccount(householdId, { type });
    for (const balanceCents of [MIN_BALANCE_CENTS, -1, 0, MAX_BALANCE_CENTS]) {
      const id = await insertAccount(householdId, { balanceCents });
      const account = await dataSource.getRepository(Account).findOneByOrFail({ householdId, id });
      expect(account.balanceCents).toBe(balanceCents);
    }
  });

  it('goes with its household', async () => {
    const householdId = await insertHousehold();
    await insertAccount(householdId);
    await dataSource.query('DELETE FROM household WHERE id = $1', [householdId]);
    expect(await dataSource.getRepository(Account).countBy({ householdId })).toBe(0);
    await expect(insertAccount(randomUUID())).rejects.toThrow(/fk_account_household_id/);
  });

  it('stays without its owner and creator when their user account is deleted', async () => {
    const householdId = await insertHousehold();
    const userId = await insertUser();
    const id = await insertAccount(householdId, { ownerId: userId, createdBy: userId });
    await dataSource.query('DELETE FROM app_user WHERE id = $1', [userId]);
    expect(
      await dataSource.getRepository(Account).findOneByOrFail({ householdId, id }),
    ).toMatchObject({ ownerId: null, createdBy: null });
  });
});
