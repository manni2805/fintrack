import { randomUUID } from 'node:crypto';
import { MAX_BOOKING_CENTS } from '@fintrack/shared';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Account } from '../../src/accounts/account.entity.js';
import { Booking } from '../../src/bookings/booking.entity.js';
import { GoalCycle } from '../../src/bookings/goal-cycle.entity.js';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { Goal } from '../../src/goals/goal.entity.js';
import { createTestDatabase } from './support.js';

/** The tables of the bookings and completed cycles: columns, names and the rules of the database. */
describe('booking schema', () => {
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

  /** A household with one account and one goal. */
  const insertGoal = async () => {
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
      repeatRule: { type: 'yearly' },
      createdAt: now,
    });
    return { householdId, goalId };
  };
  interface Parent {
    householdId: string;
    goalId: string;
  }

  const insertBooking = async (parent: Parent, values: Partial<Booking> = {}) => {
    const id = randomUUID();
    await dataSource.getRepository(Booking).insert({
      id,
      ...parent,
      cycleNo: 1,
      type: 'in',
      amountCents: 100,
      bookingDate: '2026-12-15',
      createdAt: now,
      ...values,
    });
    return id;
  };
  const insertCycle = async (
    parent: Parent,
    payoutBookingId: string,
    values: Partial<GoalCycle> = {},
  ) =>
    dataSource.getRepository(GoalCycle).insert({
      ...parent,
      cycleNo: 1,
      dueDate: null,
      paidOutCents: 100,
      endedOn: '2026-12-15',
      payoutBookingId,
      ...values,
    });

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
    expect(await columnsOf('booking')).toEqual([
      'id uuid',
      'household_id uuid',
      'goal_id uuid',
      'cycle_no integer',
      'type text',
      'amount_cents bigint',
      'booking_date date',
      'note text null',
      'created_by uuid null',
      'created_at timestamp with time zone',
      'edited_at timestamp with time zone null',
      'deleted_at timestamp with time zone null',
      'source text',
      'rate_id uuid null',
    ]);
    expect(await columnsOf('goal_cycle')).toEqual([
      'goal_id uuid',
      'cycle_no integer',
      'household_id uuid',
      'due_date date null',
      'paid_out_cents bigint',
      'ended_on date',
      'payout_booking_id uuid',
    ]);
  });

  it('names every constraint and index', async () => {
    expect(await namesOf('booking')).toEqual([
      'ck_booking_amount_cents_range',
      'ck_booking_booking_date_range',
      'ck_booking_cycle_no',
      'ck_booking_note_length',
      'ck_booking_rate_id_source',
      'ck_booking_source',
      'ck_booking_type',
      'fk_booking_created_by',
      'fk_booking_goal_id',
      'fk_booking_household_id',
      'fk_booking_rate_id',
      'ix_booking_created_by',
      'ix_booking_deleted_at',
      'ix_booking_household_id_booking_date',
      'ix_booking_household_id_goal_id_cycle_no',
      'pk_booking',
      'uq_booking_household_id_id',
      'uq_booking_rate_id_booking_date',
    ]);
    expect(await namesOf('goal_cycle')).toEqual([
      'ck_goal_cycle_cycle_no',
      'ck_goal_cycle_due_date_range',
      'ck_goal_cycle_ended_on_range',
      'ck_goal_cycle_paid_out_cents_positive',
      'fk_goal_cycle_goal_id',
      'fk_goal_cycle_household_id',
      'fk_goal_cycle_payout_booking_id',
      'pk_goal_cycle',
      'uq_goal_cycle_household_id_payout_booking_id',
    ]);
  });

  it('refuses a goal or a payout of another household and one that does not exist', async () => {
    const [first, second] = [await insertGoal(), await insertGoal()];
    for (const goalId of [second.goalId, randomUUID()]) {
      await expect(insertBooking({ ...first, goalId })).rejects.toThrow(/fk_booking_goal_id/);
    }
    const own = await insertBooking(first);
    await expect(insertCycle({ ...first, goalId: second.goalId }, own)).rejects.toThrow(
      /fk_goal_cycle_goal_id/,
    );
    for (const payout of [await insertBooking(second), randomUUID()]) {
      await expect(insertCycle(first, payout)).rejects.toThrow(/fk_goal_cycle_payout_booking_id/);
    }
  });

  it.each<[string, Partial<Booking>, RegExp]>([
    ['another type', { type: 'move' as never }, /ck_booking_type/],
    ['no amount', { amountCents: 0 }, /ck_booking_amount_cents_range/],
    ['too much', { amountCents: MAX_BOOKING_CENTS + 1 }, /ck_booking_amount_cents_range/],
    ['a date before 2000', { bookingDate: '1999-12-31' }, /ck_booking_booking_date_range/],
    ['a date after 2199', { bookingDate: '2200-01-01' }, /ck_booking_booking_date_range/],
    ['an empty note', { note: '' }, /ck_booking_note_length/],
    ['a note of 141 characters', { note: 'x'.repeat(141) }, /ck_booking_note_length/],
    ['the cycle 0', { cycleNo: 0 }, /ck_booking_cycle_no/],
  ])('refuses a booking with %s', async (_, values, constraint) => {
    await expect(insertBooking(await insertGoal(), values)).rejects.toThrow(constraint);
  });

  it.each<[string, Partial<GoalCycle>, RegExp]>([
    ['the number 0', { cycleNo: 0 }, /ck_goal_cycle_cycle_no/],
    ['no payout', { paidOutCents: 0 }, /ck_goal_cycle_paid_out_cents_positive/],
    ['a due date after 2199', { dueDate: '2200-01-01' }, /ck_goal_cycle_due_date_range/],
    ['an end before 2000', { endedOn: '1999-12-31' }, /ck_goal_cycle_ended_on_range/],
  ])('refuses a completed cycle with %s', async (_, values, constraint) => {
    const parent = await insertGoal();
    const payout = await insertBooking(parent, { type: 'out' });
    await expect(insertCycle(parent, payout, values)).rejects.toThrow(constraint);
  });

  it('completes a cycle once, and one with each payout', async () => {
    const parent = await insertGoal();
    const payout = await insertBooking(parent, { type: 'out' });
    await insertCycle(parent, payout);
    await expect(insertCycle(parent, payout, { cycleNo: 2 })).rejects.toThrow(
      /uq_goal_cycle_household_id_payout_booking_id/,
    );
    const other = await insertBooking(parent, { type: 'out' });
    await expect(insertCycle(parent, other)).rejects.toThrow(/pk_goal_cycle/);
    // The payout of a completed cycle cannot disappear without its cycle.
    await expect(dataSource.query('DELETE FROM booking WHERE id = $1', [payout])).rejects.toThrow(
      /fk_goal_cycle_payout_booking_id/,
    );
  });

  it('keeps the largest values and a note of 140 characters as they are', async () => {
    const parent = await insertGoal();
    const values = {
      type: 'out',
      amountCents: MAX_BOOKING_CENTS,
      bookingDate: '2199-12-31',
      note: '🎄'.repeat(139) + '\n',
      editedAt: now,
      deletedAt: now,
    } as const;
    const id = await insertBooking(parent, values);
    expect(await dataSource.getRepository(Booking).findOneByOrFail({ id })).toEqual({
      id,
      ...parent,
      cycleNo: 1,
      createdBy: null,
      createdAt: now,
      source: 'manual',
      rateId: null,
      ...values,
    });
  });

  it.each(['goal', 'household'] as const)('goes with its %s', async (parentTable) => {
    const [gone, kept] = [await insertGoal(), await insertGoal()];
    for (const parent of [gone, kept]) {
      await insertCycle(parent, await insertBooking(parent, { type: 'out' }));
    }
    const id = parentTable === 'goal' ? gone.goalId : gone.householdId;
    await dataSource.query(`DELETE FROM ${parentTable} WHERE id = $1`, [id]);
    for (const entity of [Booking, GoalCycle]) {
      const repository = dataSource.getRepository<Booking | GoalCycle>(entity);
      expect(await repository.countBy({ householdId: gone.householdId })).toBe(0);
      expect(await repository.countBy({ householdId: kept.householdId })).toBe(1);
    }
  });

  it('stays without its creator when their user account is deleted', async () => {
    const userId = randomUUID();
    await dataSource.query(
      `INSERT INTO app_user (id, name, email, password_hash, password_pepper_id, password_changed_at)
       VALUES ($1, 'Erika Musterfrau', 'booking-schema@example.org', 'not-a-hash', 1, now())`,
      [userId],
    );
    const id = await insertBooking(await insertGoal(), { createdBy: userId });
    await dataSource.query('DELETE FROM app_user WHERE id = $1', [userId]);
    expect(await dataSource.getRepository(Booking).findOneByOrFail({ id })).toMatchObject({
      createdBy: null,
    });
  });
});
