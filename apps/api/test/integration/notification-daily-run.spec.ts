import { RATES_TIME_ZONE } from '@fintrack/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  NOTIFICATIONS_RUN_LOCK,
  NotificationsRun,
  type NotificationsRunResult,
} from '../../src/notifications/notifications-run.js';
import { nextDailyTime } from '../../src/rates/daily-timer.js';
import { RatesRun } from '../../src/rates/rates-run.js';
import { NotificationsTestApp } from './notification-support.js';
import { captureLogs, seedAccount, seedBooking, seedGoal, seedRate } from './support.js';
import { inTimeZone } from './time-zone.js';

const DAY = 24 * 60 * 60 * 1000;

/**
 * The daily run of the reminders (ADR 0026): `rateReminder`, `goalDue` and `accountAttention`,
 * after the savings rates run, on the same timer (06:00 Europe/Berlin), under a lock of its own.
 * The clock of the tests is 2026-12-14T09:00Z, 10:00 in Berlin.
 */
describe('the daily run of the notifications', () => {
  inTimeZone('Pacific/Apia');
  const t = new NotificationsTestApp();
  let run: NotificationsRun;
  let hid: string;
  let account: string;

  beforeAll(async () => {
    await t.start();
    run = t.app.get(NotificationsRun);
  });
  afterAll(() => t.stop());
  beforeEach(async () => {
    await t.dataSource.query(`UPDATE rate SET status = 'ended', ended_at = '2026-12-01'`);
    hid = await t.household();
    account = await seedAccount(t.app, hid, { name: 'Tagesgeld' });
  });

  const of = async (kind: string, householdId = hid) =>
    (await t.storedNotifications()).filter(
      (row) => row.householdId === householdId && row.kind === kind,
    );
  /** Runs `action` with the clock at `at`, then moves it back. */
  const at = async <T>(instant: Date, action: () => Promise<T>): Promise<T> => {
    const shift = instant.getTime() - t.clock.now().getTime();
    t.clock.advance(shift);
    try {
      return await action();
    } finally {
      t.clock.advance(-shift);
    }
  };
  const goal = (values: Parameters<typeof seedGoal>[3] = {}) =>
    seedGoal(t.app, hid, account, { targetCents: 50_000, ...values });

  describe('rateReminder', () => {
    it('reminds of the next deposit of a rate as many days ahead as each user chose', async () => {
      const target = await goal({ name: 'Urlaub' });
      const tomorrow = await seedRate(t.app, hid, target, {
        amountCents: 25_000,
        startDate: '2026-11-15',
        executedCount: 1,
        lastRunOn: '2026-11-15',
      });
      const inThreeDays = await seedRate(t.app, hid, target, { startDate: '2026-12-17' });
      await t.setNotifications('editor', { rateReminder: { on: true, lead: 3 } });
      try {
        await run.run();
      } finally {
        await t.setNotifications('editor', {});
      }
      const rows = await of('rateReminder');
      expect(t.people(rows.filter((row) => row.subjectId === tomorrow))).toEqual([
        'admin',
        'editor',
        'viewer',
      ]);
      expect(t.people(rows.filter((row) => row.subjectId === inThreeDays))).toEqual(['editor']);
      expect(rows.find((row) => row.subjectId === tomorrow)).toMatchObject({
        aboutDate: '2026-12-15',
        params: { goalName: 'Urlaub', amountCents: 25_000, date: '2026-12-15' },
        target: { goalId: target },
      });
    });

    it('does not remind of an ended rate, nor of one that ends with its reached goal', async () => {
      const reached = await goal({ targetCents: 100 });
      await seedBooking(t.app, hid, reached, { amountCents: 100 });
      await seedRate(t.app, hid, reached, { startDate: '2026-12-15', endRule: { type: 'goal' } });
      await seedRate(t.app, hid, await goal(), {
        startDate: '2026-12-15',
        status: 'ended',
        endedAt: '2026-12-14',
      });
      await run.run();
      expect(await of('rateReminder')).toEqual([]);
    });

    it('reminds only admins while the rates are not shared', async () => {
      const hidden = await t.household({ rates: false });
      const target = await seedGoal(t.app, hidden, await seedAccount(t.app, hidden));
      await seedRate(t.app, hidden, target, { startDate: '2026-12-15' });
      await run.run();
      expect(t.people(await of('rateReminder', hidden))).toEqual(['admin']);
    });
  });

  describe('goalDue', () => {
    it('tells of a goal that is not reached and due within the lead time (default 7 days)', async () => {
      const due = await goal({ dueDate: '2026-12-21', name: 'Urlaub' });
      await seedBooking(t.app, hid, due, { amountCents: 20_000 });
      const reached = await goal({ dueDate: '2026-12-20', targetCents: 100 });
      await seedBooking(t.app, hid, reached, { amountCents: 100 });
      await goal({ dueDate: '2026-12-22' });
      await goal({ dueDate: '2026-12-14' });
      await run.run();
      const rows = await of('goalDue');
      expect(t.people(rows)).toEqual(['admin', 'editor', 'viewer']);
      expect(rows.map((row) => row.subjectId)).toEqual([due, due, due]);
      expect(rows[0]).toMatchObject({
        aboutDate: '2026-12-21',
        params: { goalName: 'Urlaub', date: '2026-12-21', missingCents: 30_000 },
        target: { goalId: due },
      });
    });

    it('does not tell users who switched it off or chose a shorter lead time', async () => {
      await goal({ dueDate: '2026-12-17' });
      await t.setNotifications('editor', { goalDue: { on: false, lead: 7 } });
      await t.setNotifications('viewer', { goalDue: { on: true, lead: 1 } });
      try {
        await run.run();
      } finally {
        await t.setNotifications('editor', {});
        await t.setNotifications('viewer', {});
      }
      expect(t.people(await of('goalDue'))).toEqual(['admin']);
    });
  });

  describe('accountAttention', () => {
    it('tells once an account needs “Check balance”', async () => {
      const stale = await seedAccount(t.app, hid, {
        name: 'Depot',
        balanceUpdatedAt: new Date('2026-11-13T08:00:00Z'),
      });
      await seedAccount(t.app, hid, { balanceUpdatedAt: new Date('2026-11-15T08:00:00Z') });
      await seedAccount(t.app, hid, {
        balanceUpdatedAt: new Date('2026-10-01T08:00:00Z'),
        attentionIgnoredAt: new Date('2026-12-01T08:00:00Z'),
      });
      await run.run();
      const rows = await of('accountAttention');
      expect(t.people(rows)).toEqual(['admin', 'editor', 'viewer']);
      expect(rows.map((row) => row.subjectId)).toEqual([stale, stale, stale]);
      expect(rows[0]).toMatchObject({
        // 30 days after the balance was set, in Berlin.
        aboutDate: '2026-12-13',
        params: { accountName: 'Depot', date: '2026-11-13' },
        target: { accountId: stale },
      });
    });

    it('tells only admins while the accounts are not shared', async () => {
      const hidden = await t.household({ balances: false });
      await seedAccount(t.app, hidden, { balanceUpdatedAt: new Date('2026-11-10T08:00:00Z') });
      await run.run();
      expect(t.people(await of('accountAttention', hidden))).toEqual(['admin']);
    });

    it('tells again when the reminder was ignored and is due again', async () => {
      const ignored = await seedAccount(t.app, hid, {
        balanceUpdatedAt: new Date('2026-09-01T08:00:00Z'),
        attentionIgnoredAt: new Date('2026-11-10T08:00:00Z'),
      });
      await run.run();
      const days = (await of('accountAttention')).filter((row) => row.subjectId === ignored);
      expect(days.map((row) => row.aboutDate)).toEqual(['2026-12-10', '2026-12-10', '2026-12-10']);
    });

    it('tells only of checks that became due in the last 7 days: no pile of old ones on the first run, or for a member who joins', async () => {
      // Due on 7 December (7 days ago), on 6 December (8 days ago) and in July.
      const week = await seedAccount(t.app, hid, {
        balanceUpdatedAt: new Date('2026-11-07T08:00:00Z'),
      });
      await seedAccount(t.app, hid, { balanceUpdatedAt: new Date('2026-11-06T08:00:00Z') });
      await seedAccount(t.app, hid, { balanceUpdatedAt: new Date('2026-06-01T08:00:00Z') });
      await run.run();
      const rows = await of('accountAttention');
      expect(rows.map((row) => row.subjectId)).toEqual([week, week, week]);
      expect(rows[0]!.aboutDate).toBe('2026-12-07');
    });
  });

  it('makes nothing twice, in a second run or on the next day', async () => {
    await seedRate(t.app, hid, await goal({ dueDate: '2026-12-20' }), { startDate: '2026-12-15' });
    await seedAccount(t.app, hid, { balanceUpdatedAt: new Date('2026-11-12T08:00:00Z') });
    const first = await run.run();
    expect(first.created).toBeGreaterThanOrEqual(9);
    const mine = async () =>
      (await t.storedNotifications()).filter((row) => row.householdId === hid).length;
    const count = await mine();
    expect(count).toBe(9);
    expect(await run.run()).toMatchObject({ skipped: false, created: 0 });
    await at(new Date('2026-12-14T23:30:00Z'), () => run.run());
    expect(await mine()).toBe(count);
  });

  it('skips while another process holds its lock', async () => {
    await goal({ dueDate: '2026-12-20' });
    const runner = t.dataSource.createQueryRunner();
    await runner.connect();
    try {
      await runner.query('SELECT pg_advisory_lock($1)', [NOTIFICATIONS_RUN_LOCK]);
      expect(await run.run()).toEqual({ skipped: true, households: 0, created: 0, failed: 0 });
      await runner.query('SELECT pg_advisory_unlock($1)', [NOTIFICATIONS_RUN_LOCK]);
    } finally {
      await runner.release();
    }
    expect(await run.run()).toMatchObject({ skipped: false });
    expect(await of('goalDue')).toHaveLength(3);
  });

  it('keeps going when one household fails, and logs counts only', async () => {
    await goal({ dueDate: '2026-12-20', name: 'Geheimes Ziel' });
    const other = await t.household();
    await seedGoal(t.app, other, await seedAccount(t.app, other), { dueDate: '2026-12-20' });
    await t.dataSource.query(`
      CREATE FUNCTION test_refuse_notification() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.household_id = '${hid}' THEN RAISE EXCEPTION 'refused by the test'; END IF;
        RETURN NEW;
      END $$`);
    await t.dataSource.query(
      'CREATE TRIGGER test_refuse_notification BEFORE INSERT ON notification FOR EACH ROW EXECUTE FUNCTION test_refuse_notification()',
    );
    let result: NotificationsRunResult | undefined;
    try {
      const logs = await captureLogs(async () => {
        result = await run.run();
      });
      expect(logs).toContain('Notifications run');
      expect(logs).not.toMatch(new RegExp(`${hid}|${other}|Geheimes Ziel`));
    } finally {
      await t.dataSource.query('DROP TRIGGER test_refuse_notification ON notification');
      await t.dataSource.query('DROP FUNCTION test_refuse_notification()');
    }
    expect(result).toMatchObject({ skipped: false, failed: 1 });
    expect(await of('goalDue')).toEqual([]);
    expect(await of('goalDue', other)).toHaveLength(3);
  });

  it('runs after the savings rates on the same timer, also across the change to summer time', async () => {
    // A daily rate: before the rates run its next date is today, after it tomorrow.
    await seedRate(t.app, hid, await goal(), {
      rhythm: { type: 'custom', every: 1, unit: 'day' },
      startDate: '2027-03-25',
      executedCount: 1,
      lastRunOn: '2027-03-25',
    });
    const rates = t.app.get(RatesRun);
    // The mornings the timer fires: 06:00 in Berlin, 05:00 UTC in winter, 04:00 UTC in summer.
    const saturday = nextDailyTime(new Date('2027-03-26T12:00:00Z'), 6, RATES_TIME_ZONE);
    const sunday = nextDailyTime(saturday, 6, RATES_TIME_ZONE);
    expect([saturday.toISOString(), sunday.toISOString()]).toEqual([
      '2027-03-27T05:00:00.000Z',
      '2027-03-28T04:00:00.000Z',
    ]);
    await at(saturday, () => rates.daily());
    expect((await of('rateReminder')).map((row) => row.aboutDate)).toEqual(
      Array(3).fill('2027-03-28'),
    );
    await at(sunday, () => rates.daily());
    expect((await of('rateReminder')).map((row) => row.aboutDate).sort()).toEqual([
      ...Array(3).fill('2027-03-28'),
      ...Array(3).fill('2027-03-29'),
    ]);
    // The day before is not told again; nothing is told for a day twice.
    await at(new Date(sunday.getTime() + DAY / 2), () => rates.daily());
    expect(await of('rateReminder')).toHaveLength(6);
  });
});
