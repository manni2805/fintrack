import { randomUUID } from 'node:crypto';
import { MAX_RATE_CENTS } from '@fintrack/shared';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Account } from '../../src/accounts/account.entity.js';
import { Booking } from '../../src/bookings/booking.entity.js';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { Goal } from '../../src/goals/goal.entity.js';
import { Rate } from '../../src/rates/rate.entity.js';
import { createTestDatabase } from './support.js';

/** The table of savings rates and the link of a booking to its rate (data model: rate, booking). */
describe('rate schema', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = new DataSource(createDataSourceOptions(await createTestDatabase()));
    await dataSource.initialize();
    await dataSource.runMigrations({ transaction: 'each' });
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  const now = new Date('2026-12-15T09:00:00Z');

  interface Parent {
    householdId: string;
    goalId: string;
  }

  /** A household with one account and one goal. */
  const insertGoal = async (): Promise<Parent> => {
    const [householdId, accountId, goalId] = [randomUUID(), randomUUID(), randomUUID()];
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
    await dataSource.getRepository(Goal).insert({
      id: goalId,
      householdId,
      accountId,
      name: 'Urlaub',
      icon: 'plane',
      targetCents: 100,
      repeatRule: { type: 'none' },
      createdAt: now,
    });
    return { householdId, goalId };
  };

  const insertRate = async (parent: Parent, values: Partial<Rate> = {}) => {
    const id = randomUUID();
    await dataSource.getRepository(Rate).insert({
      id,
      ...parent,
      amountCents: 4_500,
      rhythm: { type: 'monthly' },
      startDate: '2026-12-15',
      endRule: { type: 'never' },
      createdAt: now,
      ...values,
    });
    return id;
  };

  const insertBooking = async (parent: Parent, values: Partial<Booking> = {}) => {
    const id = randomUUID();
    await dataSource.getRepository(Booking).insert({
      id,
      ...parent,
      cycleNo: 1,
      type: 'in',
      amountCents: 4_500,
      bookingDate: '2026-12-15',
      createdAt: now,
      ...values,
    });
    return id;
  };

  const columnsOf = async (table: string) => {
    const rows: { column_name: string; data_type: string; is_nullable: string }[] =
      await dataSource.query(
        `SELECT column_name, data_type, is_nullable FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
        [table],
      );
    return rows.map(
      (row) => `${row.column_name} ${row.data_type}${row.is_nullable === 'YES' ? ' null' : ''}`,
    );
  };
  const namesOf = async (table: string) => {
    const rows: { name: string }[] = await dataSource.query(
      `SELECT conname AS name FROM pg_constraint
        WHERE conrelid = $1::regclass AND contype <> 'n'
       UNION SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = $1::text
       ORDER BY name`,
      [table],
    );
    return rows.map((row) => row.name);
  };

  it('has the columns of the data model', async () => {
    expect(await columnsOf('rate')).toEqual([
      'id uuid',
      'household_id uuid',
      'goal_id uuid',
      'amount_cents bigint',
      'rhythm jsonb',
      'start_date date',
      'end_rule jsonb',
      'executed_count integer',
      'last_run_on date null',
      'status text',
      'ended_at date null',
      'created_by uuid null',
      'created_at timestamp with time zone',
    ]);
    expect((await columnsOf('booking')).slice(-2)).toEqual(['source text', 'rate_id uuid null']);
  });

  it('names every constraint and index', async () => {
    expect(await namesOf('rate')).toEqual([
      'ck_rate_amount_cents_range',
      'ck_rate_end_rule',
      'ck_rate_ended_at',
      'ck_rate_ended_at_range',
      'ck_rate_executed_count',
      'ck_rate_last_run_on_range',
      'ck_rate_rhythm',
      'ck_rate_start_date_range',
      'ck_rate_status',
      'fk_rate_created_by',
      'fk_rate_goal_id',
      'fk_rate_household_id',
      'ix_rate_created_by',
      'ix_rate_household_id_goal_id',
      'ix_rate_status_active',
      'pk_rate',
      'uq_rate_household_id_id',
    ]);
    expect(await namesOf('booking')).toEqual(
      expect.arrayContaining([
        'ck_booking_source',
        'ck_booking_rate_id_source',
        'fk_booking_rate_id',
        'uq_booking_rate_id_booking_date',
      ]),
    );
  });

  it('starts a rate active, with nothing booked, and a booking as made by hand', async () => {
    const parent = await insertGoal();
    const id = await insertRate(parent);
    expect(await dataSource.getRepository(Rate).findOneByOrFail({ id })).toMatchObject({
      executedCount: 0,
      lastRunOn: null,
      status: 'active',
      endedAt: null,
      createdBy: null,
    });
    const booking = await insertBooking(parent);
    expect(await dataSource.getRepository(Booking).findOneByOrFail({ id: booking })).toMatchObject({
      source: 'manual',
      rateId: null,
    });
  });

  it('refuses a goal or a rate of another household and one that does not exist', async () => {
    const [first, second] = [await insertGoal(), await insertGoal()];
    for (const goalId of [second.goalId, randomUUID()]) {
      await expect(insertRate({ ...first, goalId })).rejects.toThrow(/fk_rate_goal_id/);
    }
    for (const rateId of [await insertRate(second), randomUUID()]) {
      await expect(insertBooking(first, { source: 'rate', rateId })).rejects.toThrow(
        /fk_booking_rate_id/,
      );
    }
  });

  it.each<[string, Partial<Rate>, RegExp]>([
    ['no amount', { amountCents: 0 }, /ck_rate_amount_cents_range/],
    ['too much', { amountCents: MAX_RATE_CENTS + 1 }, /ck_rate_amount_cents_range/],
    ['a start before 2000', { startDate: '1999-12-31' }, /ck_rate_start_date_range/],
    ['a start after 2199', { startDate: '2200-01-01' }, /ck_rate_start_date_range/],
    ['the rhythm none', { rhythm: { type: 'none' } as never }, /ck_rate_rhythm/],
    [
      'a rhythm with a field of custom',
      { rhythm: { type: 'monthly', every: 2 } as never },
      /ck_rate_rhythm/,
    ],
    [
      'a custom rhythm without a unit',
      { rhythm: { type: 'custom', every: 2 } as never },
      /ck_rate_rhythm/,
    ],
    [
      'a custom rhythm of 1000',
      { rhythm: { type: 'custom', every: 1000, unit: 'day' } },
      /ck_rate_rhythm/,
    ],
    ['an unknown end', { endRule: { type: 'later' } as never }, /ck_rate_end_rule/],
    ['an end date without a date', { endRule: { type: 'date' } as never }, /ck_rate_end_rule/],
    [
      'an end date that is no date',
      { endRule: { type: 'date', date: 'soon' } },
      /ck_rate_end_rule/,
    ],
    ['an end after 0 deposits', { endRule: { type: 'count', count: 0 } }, /ck_rate_end_rule/],
    ['an end after 1000 deposits', { endRule: { type: 'count', count: 1000 } }, /ck_rate_end_rule/],
    [
      'a count with the end never',
      { endRule: { type: 'never', count: 1 } as never },
      /ck_rate_end_rule/,
    ],
    ['a negative count of deposits', { executedCount: -1 }, /ck_rate_executed_count/],
    ['another status', { status: 'paused' as never }, /ck_rate_status/],
    ['an end without the status', { endedAt: '2026-12-15' }, /ck_rate_ended_at/],
    ['the status without an end', { status: 'ended' }, /ck_rate_ended_at/],
    ['a run after 2199', { lastRunOn: '2200-01-01' }, /ck_rate_last_run_on_range/],
    ['an end after 2199', { status: 'ended', endedAt: '2200-01-01' }, /ck_rate_ended_at_range/],
  ])('refuses a rate with %s', async (_, values, constraint) => {
    await expect(insertRate(await insertGoal(), values)).rejects.toThrow(constraint);
  });

  it('takes every rhythm and end of the shared package', async () => {
    const parent = await insertGoal();
    for (const values of [
      { rhythm: { type: 'custom', every: 999, unit: 'week' } },
      { rhythm: { type: 'yearly' }, endRule: { type: 'goal' } },
      { endRule: { type: 'date', date: '2199-12-31' } },
      { endRule: { type: 'count', count: 999 } },
      { status: 'ended', endedAt: '2026-12-15' },
    ] as Partial<Rate>[]) {
      await expect(insertRate(parent, values)).resolves.toEqual(expect.any(String));
    }
  });

  it('refuses a booking of a rate that is not marked as one', async () => {
    const parent = await insertGoal();
    const rateId = await insertRate(parent);
    await expect(insertBooking(parent, { rateId })).rejects.toThrow(/ck_booking_rate_id_source/);
    await expect(insertBooking(parent, { source: 'standing' as never })).rejects.toThrow(
      /ck_booking_source/,
    );
  });

  it('books a date of a rate once, also when that booking was deleted', async () => {
    const parent = await insertGoal();
    const rateId = await insertRate(parent);
    await insertBooking(parent, { source: 'rate', rateId, deletedAt: now });
    await expect(insertBooking(parent, { source: 'rate', rateId })).rejects.toThrow(
      /uq_booking_rate_id_booking_date/,
    );
    await insertBooking(parent, { source: 'rate', rateId, bookingDate: '2027-01-15' });
    // Bookings by hand on the same day are not limited.
    await insertBooking(parent);
    await insertBooking(parent);
  });

  it('keeps the bookings of a rate that goes, as made by a rate', async () => {
    const parent = await insertGoal();
    const rateId = await insertRate(parent);
    const booking = await insertBooking(parent, { source: 'rate', rateId });
    await dataSource.query('DELETE FROM rate WHERE id = $1', [rateId]);
    expect(await dataSource.getRepository(Booking).findOneByOrFail({ id: booking })).toMatchObject({
      householdId: parent.householdId,
      source: 'rate',
      rateId: null,
    });
  });

  it.each(['goal', 'household'] as const)('goes with its %s', async (parentTable) => {
    const [gone, kept] = [await insertGoal(), await insertGoal()];
    for (const parent of [gone, kept]) {
      const rateId = await insertRate(parent);
      await insertBooking(parent, { source: 'rate', rateId });
    }
    const id = parentTable === 'goal' ? gone.goalId : gone.householdId;
    await dataSource.query(`DELETE FROM ${parentTable} WHERE id = $1`, [id]);
    const rates = dataSource.getRepository(Rate);
    expect(await rates.countBy({ householdId: gone.householdId })).toBe(0);
    expect(await rates.countBy({ householdId: kept.householdId })).toBe(1);
  });

  it('stays without its creator when their user account is deleted', async () => {
    const userId = randomUUID();
    await dataSource.query(
      `INSERT INTO app_user (id, name, email, password_hash, password_pepper_id, password_changed_at)
       VALUES ($1, 'Erika Musterfrau', 'rate-schema@example.org', 'not-a-hash', 1, now())`,
      [userId],
    );
    const id = await insertRate(await insertGoal(), { createdBy: userId });
    await dataSource.query('DELETE FROM app_user WHERE id = $1', [userId]);
    expect(await dataSource.getRepository(Rate).findOneByOrFail({ id })).toMatchObject({
      createdBy: null,
    });
  });
});
