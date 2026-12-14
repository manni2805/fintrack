import { randomUUID } from 'node:crypto';
import { GOAL_ICONS, MAX_GOAL_TARGET_CENTS, REPEAT_TYPES, REPEAT_UNITS } from '@fintrack/shared';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Account } from '../../src/accounts/account.entity.js';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { Goal } from '../../src/goals/goal.entity.js';
import { createTestDatabase } from './support.js';

/** The table of savings goals (data model: goal): columns, names and the rules of the database. */
describe('goal schema', () => {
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
  const now = new Date('2026-12-14T09:00:00Z');

  /** A household with one account. */
  const insertHousehold = async () => {
    const [householdId, accountId] = [randomUUID(), randomUUID()];
    await dataSource.query(
      `INSERT INTO household (id, name, is_private) VALUES ($1, 'Wir zwei', false)`,
      [householdId],
    );
    await dataSource.getRepository(Account).insert({
      id: accountId,
      householdId,
      name: 'Tagesgeld',
      type: 'savings',
      balanceCents: 0,
      balanceUpdatedAt: now,
      createdAt: now,
    });
    return { householdId, accountId };
  };

  const insertGoal = async (
    parent: { householdId: string; accountId: string },
    values: Partial<Goal> = {},
  ) => {
    const id = randomUUID();
    await dataSource.getRepository(Goal).insert({
      id,
      ...parent,
      name: `Ziel ${++counter}`,
      icon: 'target',
      targetCents: 100,
      dueDate: null,
      repeatRule: { type: 'none' },
      createdBy: null,
      createdAt: now,
      ...values,
    });
    return id;
  };
  const due = (dueDate: string | null, dueAnchor: string | null) => ({ dueDate, dueAnchor });
  const read = (householdId: string, id: string) =>
    dataSource.getRepository(Goal).findOneByOrFail({ householdId, id });

  it('has the columns of the data model', async () => {
    const rows: { column_name: string; data_type: string; is_nullable: string }[] =
      await dataSource.query(
        `SELECT column_name, data_type, is_nullable FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'goal' ORDER BY ordinal_position`,
      );
    expect(
      rows.map(
        (row) => `${row.column_name} ${row.data_type}${row.is_nullable === 'YES' ? ' null' : ''}`,
      ),
    ).toEqual([
      'id uuid',
      'household_id uuid',
      'account_id uuid',
      'name text',
      'icon text',
      'target_cents bigint',
      'due_date date null',
      'repeat_rule jsonb',
      'created_by uuid null',
      'created_at timestamp with time zone',
      'cycle_no integer',
      'due_anchor date null',
      'due_chosen_cycle_no integer',
    ]);
  });

  it('names every constraint and index', async () => {
    const rows: { name: string }[] = await dataSource.query(
      `SELECT conname AS name FROM pg_constraint
        WHERE conrelid = 'goal'::regclass AND contype <> 'n'
       UNION SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'goal'
       ORDER BY name`,
    );
    expect(rows.map((row) => row.name)).toEqual([
      'ck_goal_cycle_no',
      'ck_goal_due_anchor',
      'ck_goal_due_anchor_range',
      'ck_goal_due_chosen_cycle_no',
      'ck_goal_due_date_range',
      'ck_goal_icon_not_blank',
      'ck_goal_name_length',
      'ck_goal_repeat_rule',
      'ck_goal_target_cents_range',
      'fk_goal_account_id',
      'fk_goal_created_by',
      'fk_goal_household_id',
      'ix_goal_created_by',
      'ix_goal_household_id_account_id',
      'pk_goal',
      'uq_goal_household_id_id',
      'uq_goal_household_id_lower_name',
    ]);
  });

  it('keeps a name once per household, without regard to case', async () => {
    const [first, second] = [await insertHousehold(), await insertHousehold()];
    await insertGoal(first, { name: 'Urlaub' });
    await expect(insertGoal(first, { name: 'URLAUB' })).rejects.toThrow(
      /uq_goal_household_id_lower_name/,
    );
    await insertGoal(second, { name: 'urlaub' });
  });

  it('refuses an account of another household and one that does not exist', async () => {
    const [first, second] = [await insertHousehold(), await insertHousehold()];
    for (const accountId of [second.accountId, randomUUID()]) {
      await expect(insertGoal({ ...first, accountId })).rejects.toThrow(/fk_goal_account_id/);
    }
  });

  it.each<[string, Partial<Goal>, RegExp]>([
    ['an empty name', { name: '' }, /ck_goal_name_length/],
    ['a name of 61 characters', { name: 'x'.repeat(61) }, /ck_goal_name_length/],
    ['an empty icon', { icon: ' ' as never }, /ck_goal_icon_not_blank/],
    ['no target', { targetCents: 0 }, /ck_goal_target_cents_range/],
    ['too much', { targetCents: MAX_GOAL_TARGET_CENTS + 1 }, /ck_goal_target_cents_range/],
    [
      'a date before 2000',
      due('1999-12-31', '2026-01-01'),
      /ck_goal_due_date_range|ck_goal_due_anchor/,
    ],
    ['a date after 2199', due('2200-01-01', '2026-01-01'), /ck_goal_due_date_range/],
    ['the date infinity', due('infinity', '2026-01-01'), /ck_goal_due_date_range/],
    ['an anchor before 2000', due('2026-01-01', '1999-12-31'), /ck_goal_due_anchor_range/],
    ['an anchor after 2199', due(null, '2200-01-01'), /ck_goal_due_anchor_range/],
    ['a due date without an anchor', due('2026-01-01', null), /ck_goal_due_anchor/],
    ['a due date before its anchor', due('2026-01-01', '2026-01-02'), /ck_goal_due_anchor/],
    ['the cycle 0', { cycleNo: 0, dueChosenCycleNo: 0 }, /ck_goal_(cycle_no|due_chosen_cycle_no)/],
    ['a due date chosen in a later cycle', { dueChosenCycleNo: 2 }, /ck_goal_due_chosen_cycle_no/],
  ])('refuses %s', async (_, values, constraint) => {
    await expect(insertGoal(await insertHousehold(), values)).rejects.toThrow(constraint);
  });

  it.each([
    'null',
    '"weekly"',
    '[]',
    '{}',
    '{"type": null}',
    '{"type": "daily"}',
    '{"type": "weekly", "every": 2}',
    '{"type": "none", "unit": "day"}',
    '{"type": "custom"}',
    '{"type": "custom", "every": 2}',
    '{"type": "custom", "unit": "week"}',
    '{"type": "custom", "every": 0, "unit": "week"}',
    '{"type": "custom", "every": 1000, "unit": "week"}',
    '{"type": "custom", "every": 1.5, "unit": "week"}',
    '{"type": "custom", "every": "2", "unit": "week"}',
    '{"type": "custom", "every": 2, "unit": "hour"}',
    '{"type": "custom", "every": 2, "unit": "week", "from": "2026-12-14"}',
  ])('refuses the repeat rule %s', async (rule) => {
    const parent = await insertHousehold();
    const id = await insertGoal(parent);
    await expect(
      dataSource.query('UPDATE goal SET repeat_rule = $1::jsonb WHERE id = $2', [rule, id]),
    ).rejects.toThrow(/ck_goal_repeat_rule/);
  });

  it('keeps every icon, repeat rule, the limits of the target and dates as they are', async () => {
    const parent = await insertHousehold();
    const values: Partial<Goal>[] = [
      ...GOAL_ICONS.map((icon) => ({ icon })),
      ...REPEAT_TYPES.filter((type) => type !== 'custom').map((type) => ({ repeatRule: { type } })),
      ...REPEAT_UNITS.map((unit) => ({
        repeatRule: { type: 'custom' as const, every: unit === 'day' ? 1 : 999, unit },
      })),
      { targetCents: 1 },
      { targetCents: MAX_GOAL_TARGET_CENTS },
      due('2000-01-01', '2000-01-01'),
      due('2199-12-31', '2000-01-01'),
      due(null, '2199-12-31'),
      { cycleNo: 3, dueChosenCycleNo: 2 },
    ];
    for (const value of values) {
      expect(await read(parent.householdId, await insertGoal(parent, value))).toMatchObject(value);
    }
  });

  it('stops deleting an account that goals use', async () => {
    const parent = await insertHousehold();
    const id = await insertGoal(parent);
    const remove = () => dataSource.query('DELETE FROM account WHERE id = $1', [parent.accountId]);
    await expect(remove()).rejects.toThrow(/fk_goal_account_id/);
    await dataSource.query('DELETE FROM goal WHERE id = $1', [id]);
    await remove();
  });

  it('goes with its household, together with the account it uses', async () => {
    const [gone, kept] = [await insertHousehold(), await insertHousehold()];
    for (const parent of [gone, kept]) await insertGoal(parent);
    await dataSource.query('DELETE FROM household WHERE id = $1', [gone.householdId]);
    for (const entity of [Goal, Account]) {
      const repository = dataSource.getRepository<Goal | Account>(entity);
      expect(await repository.countBy({ householdId: gone.householdId })).toBe(0);
      expect(await repository.countBy({ householdId: kept.householdId })).toBe(1);
    }
  });

  it('stays without its creator when their user account is deleted', async () => {
    const userId = randomUUID();
    await dataSource.query(
      `INSERT INTO app_user (id, name, email, password_hash, password_pepper_id, password_changed_at)
       VALUES ($1, 'Erika Musterfrau', 'goal-schema@example.org', 'not-a-hash', 1, now())`,
      [userId],
    );
    const parent = await insertHousehold();
    const id = await insertGoal(parent, { createdBy: userId });
    await dataSource.query('DELETE FROM app_user WHERE id = $1', [userId]);
    expect(await read(parent.householdId, id)).toMatchObject({ createdBy: null });
  });
});
