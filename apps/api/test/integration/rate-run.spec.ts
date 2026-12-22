import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationsService } from '../../src/notifications/notifications.service.js';
import { RATES_RUN_LOCK, RatesRun, type RatesRunResult } from '../../src/rates/rates-run.js';
import type { Rate } from '../../src/rates/rate.entity.js';
import { householdLock, whileLocked } from './locks.js';
import { RatesTestApp } from './rate-support.js';
import { captureLogs, seedAccount, seedBooking, seedGoal, seedRate } from './support.js';
import { inTimeZone } from './time-zone.js';

const HOUR = 60 * 60 * 1000;

/** The daily run: every active rate of every household, each in its own transaction (ADR 0025). */
describe('the daily run of the savings rates', () => {
  inTimeZone('Pacific/Apia');
  const t = new RatesTestApp();
  let run: RatesRun;
  let hid: string;
  let goal: string;

  beforeAll(async () => {
    await t.start();
    run = t.app.get(RatesRun);
  });
  afterAll(() => t.stop());
  beforeEach(async () => {
    // Each test starts with no rate that is due.
    await t.dataSource.query(`UPDATE rate SET status = 'ended', ended_at = '2026-12-01'`);
    hid = await t.household();
    goal = await seedGoal(t.app, hid, await seedAccount(t.app, hid), { targetCents: 10_000_000 });
  });

  /** A monthly rate that booked up to `lastRunOn`. */
  const seed = (householdId: string, goalId: string, values: Partial<Rate> = {}) =>
    seedRate(t.app, householdId, goalId, {
      startDate: '2026-09-14',
      amountCents: 4_500,
      ...values,
    });
  const dates = async (householdId = hid) =>
    (await t.storedBookings(householdId)).map(({ bookingDate }) => bookingDate).sort();

  it('books the dates of every household and catches up on missed ones, in order', async () => {
    const missed = await seed(hid, goal, { executedCount: 1, lastRunOn: '2026-09-14' });
    const other = await t.household();
    const otherGoal = await seedGoal(t.app, other, await seedAccount(t.app, other));
    await seed(other, otherGoal, { startDate: '2026-12-14' });
    await seed(other, otherGoal, { startDate: '2026-12-15' });

    // The rate that starts tomorrow is not due.
    expect(await run.run()).toEqual({ skipped: false, rates: 2, booked: 4, ended: 0, failed: 0 });
    expect(await dates()).toEqual(['2026-10-14', '2026-11-14', '2026-12-14']);
    expect(await dates(other)).toEqual(['2026-12-14']);
    expect((await t.storedRates(hid)).find(({ id }) => id === missed)).toMatchObject({
      executedCount: 4,
      lastRunOn: '2026-12-14',
    });
  });

  it('books a date once, however often it runs', async () => {
    await seed(hid, goal, { startDate: '2026-12-14' });
    await run.run();
    expect(await run.run()).toMatchObject({ rates: 0, booked: 0 });
    t.clock.advance(HOUR);
    await run.run();
    t.clock.advance(-HOUR);
    expect(await dates()).toEqual(['2026-12-14']);
  });

  it('takes the day in Berlin, whatever the zone of the server', async () => {
    await seed(hid, goal, { startDate: '2026-12-15' });
    // 22:59 UTC is still the 14th in Berlin, 23:00 is the 15th.
    t.clock.advance(13 * HOUR + 59 * 60 * 1000);
    try {
      expect(await run.run()).toMatchObject({ booked: 0 });
      t.clock.advance(60 * 1000);
      expect(await run.run()).toMatchObject({ booked: 1 });
    } finally {
      t.clock.advance(-14 * HOUR);
    }
  });

  it('does not book again the date of a booking the user deleted', async () => {
    const id = await seed(hid, goal, { executedCount: 3, lastRunOn: '2026-11-14' });
    await seedBooking(t.app, hid, goal, {
      source: 'rate',
      rateId: id,
      bookingDate: '2026-12-14',
      deletedAt: t.clock.now(),
    });
    expect(await run.run()).toMatchObject({ booked: 0 });
    expect(await t.storedBookings(hid)).toHaveLength(1);
  });

  it('applies each end rule', async () => {
    const byCount = await seed(hid, goal, { endRule: { type: 'count', count: 2 } });
    const byDate = await seed(hid, goal, { endRule: { type: 'date', date: '2026-10-31' } });
    const small = await seedGoal(t.app, hid, await seedAccount(t.app, hid), { targetCents: 9_000 });
    const byGoal = await seed(hid, small, { endRule: { type: 'goal' } });
    const never = await seed(hid, goal, { endRule: { type: 'never' } });

    expect(await run.run()).toEqual({
      skipped: false,
      rates: 4,
      booked: 2 + 2 + 2 + 4,
      ended: 3,
      failed: 0,
    });
    const stored = new Map((await t.storedRates(hid)).map((rate) => [rate.id, rate]));
    expect(stored.get(byCount)).toMatchObject({
      executedCount: 2,
      status: 'ended',
      endedAt: '2026-12-14',
    });
    expect(stored.get(byDate)).toMatchObject({
      executedCount: 2,
      status: 'ended',
      endedAt: '2026-12-14',
    });
    expect(stored.get(byGoal)).toMatchObject({
      executedCount: 2,
      status: 'ended',
      endedAt: '2026-12-14',
    });
    expect(stored.get(never)).toMatchObject({ executedCount: 4, status: 'active', endedAt: null });
  });

  it('keeps going when one rate fails, and books nothing of it', async () => {
    const failing = await seed(hid, goal, { startDate: '2026-12-14' });
    const other = await t.household();
    await seed(other, await seedGoal(t.app, other, await seedAccount(t.app, other)), {
      startDate: '2026-12-14',
    });
    await t.dataSource.query(`
      CREATE FUNCTION test_refuse_booking() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.rate_id = '${failing}' THEN RAISE EXCEPTION 'refused by the test'; END IF;
        RETURN NEW;
      END $$`);
    await t.dataSource.query(
      'CREATE TRIGGER test_refuse_booking BEFORE INSERT ON booking FOR EACH ROW EXECUTE FUNCTION test_refuse_booking()',
    );
    let result: RatesRunResult | undefined;
    try {
      const logs = await captureLogs(async () => {
        result = await run.run();
      });
      expect(logs).toContain('Booking a savings rate failed');
      expect(logs).not.toContain(failing);
    } finally {
      await t.dataSource.query('DROP TRIGGER test_refuse_booking ON booking');
      await t.dataSource.query('DROP FUNCTION test_refuse_booking()');
    }
    expect(result).toEqual({ skipped: false, rates: 2, booked: 1, ended: 0, failed: 1 });
    expect(await t.storedBookings(hid)).toEqual([]);
    expect((await t.storedRates(hid))[0]).toMatchObject({ executedCount: 0, lastRunOn: null });
    expect(await dates(other)).toEqual(['2026-12-14']);
    // The next run books it.
    expect(await run.run()).toMatchObject({ booked: 1, failed: 0 });
  });

  it('books once when two runs meet: the second one skips', async () => {
    await seed(hid, goal, { startDate: '2026-12-14' });
    let second: RatesRunResult | undefined;
    const [first] = await whileLocked(
      t.dataSource,
      householdLock(hid),
      [() => run.run()],
      async () => {
        second = await run.run();
      },
    );
    expect(second).toEqual({ skipped: true, rates: 0, booked: 0, ended: 0, failed: 0 });
    expect(first).toMatchObject({ skipped: false, booked: 1 });
    expect(await dates()).toEqual(['2026-12-14']);
  });

  it('skips while another process holds the lock of the run', async () => {
    await seed(hid, goal, { startDate: '2026-12-14' });
    const runner = t.dataSource.createQueryRunner();
    await runner.connect();
    try {
      await runner.query('SELECT pg_advisory_lock($1)', [RATES_RUN_LOCK]);
      expect(await run.run()).toMatchObject({ skipped: true });
      await runner.query('SELECT pg_advisory_unlock($1)', [RATES_RUN_LOCK]);
    } finally {
      await runner.release();
    }
    expect(await run.run()).toMatchObject({ skipped: false, booked: 1 });
  });

  it('logs counts only', async () => {
    await seed(hid, goal, { startDate: '2026-12-14', amountCents: 7_654_321 });
    const logs = await captureLogs(async () => {
      await run.run();
    });
    expect(logs).toContain('Savings rates run');
    expect(logs).not.toMatch(new RegExp(`7654321|${hid}|${goal}`));
  });

  /** What the status of the administration shows (S34). */
  describe('remembers when it last went well', () => {
    const lastRun = async () =>
      (
        (await t.dataSource.query('SELECT job, succeeded_at FROM job_run')) as {
          job: string;
          succeeded_at: Date;
        }[]
      ).map((row) => [row.job, row.succeeded_at]);

    it('after a run with bookings and after one with nothing to do', async () => {
      await seed(hid, goal, { startDate: '2026-12-14' });
      t.clock.advance(HOUR);
      const first = t.clock.now();
      expect(await run.run()).toMatchObject({ booked: 1, failed: 0 });
      expect(await lastRun()).toEqual([['rates.run', first]]);
      t.clock.advance(HOUR);
      expect(await run.run()).toMatchObject({ rates: 0 });
      expect(await lastRun()).toEqual([['rates.run', t.clock.now()]]);
      t.clock.advance(-2 * HOUR);
    });

    it('but not after a run in which a rate failed, or that was skipped', async () => {
      await run.run();
      const before = await lastRun();
      await seed(hid, goal, { startDate: '2026-12-14' });
      t.clock.advance(HOUR);
      const failing = vi
        .spyOn(t.app.get(NotificationsService), 'rateExecuted')
        .mockRejectedValueOnce(new Error('refused by the test'));
      try {
        expect(await run.run()).toMatchObject({ booked: 0, failed: 1 });
      } finally {
        failing.mockRestore();
      }
      expect(await lastRun()).toEqual(before);

      const runner = t.dataSource.createQueryRunner();
      await runner.connect();
      try {
        await runner.query('SELECT pg_advisory_lock($1)', [RATES_RUN_LOCK]);
        expect(await run.run()).toMatchObject({ skipped: true });
        await runner.query('SELECT pg_advisory_unlock($1)', [RATES_RUN_LOCK]);
      } finally {
        await runner.release();
      }
      expect(await lastRun()).toEqual(before);
      t.clock.advance(-HOUR);
    });

    it('and keeps the bookings if it cannot write that down', async () => {
      await seed(hid, goal, { startDate: '2026-12-14' });
      await t.dataSource.query('ALTER TABLE job_run RENAME TO job_run_away');
      let result: RatesRunResult | undefined;
      try {
        const logs = await captureLogs(async () => {
          result = await run.run();
        });
        expect(logs).toContain('Recording the savings rates run failed');
      } finally {
        await t.dataSource.query('ALTER TABLE job_run_away RENAME TO job_run');
      }
      expect(result).toEqual({ skipped: false, rates: 1, booked: 1, ended: 0, failed: 0 });
      expect(await dates()).toEqual(['2026-12-14']);
    });
  });
});
