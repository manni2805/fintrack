import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NotificationsRun } from '../../src/notifications/notifications-run.js';
import { NotificationsTestApp } from './notification-support.js';
import { seedAccount, seedGoal, seedRate } from './support.js';

/** The reminders of a household in another time zone, and after it changed (ADR 0031). */
describe('the reminders and the time zone of the household', () => {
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
    t.clock.set(new Date('2026-12-14T10:30:00Z'));
    await t.dataSource.query(`UPDATE rate SET status = 'ended', ended_at = '2026-12-01'`);
    hid = await t.household();
    account = await seedAccount(t.app, hid);
  });

  const move = (timeZone: string) =>
    t.dataSource.query('UPDATE household SET time_zone = $2 WHERE id = $1', [hid, timeZone]);
  const of = async (kind: string) =>
    (await t.storedNotifications()).filter((row) => row.householdId === hid && row.kind === kind);

  it('count the days from today in the household', async () => {
    // The 13th in Pago Pago, the 14th in Berlin, the 15th in Kiritimati.
    await seedRate(t.app, hid, await seedGoal(t.app, hid, account), { startDate: '2026-12-15' });
    await move('Pacific/Pago_Pago');
    await run.run();
    expect(await of('rateReminder')).toEqual([]);
    await move('Pacific/Kiritimati');
    await run.run();
    expect(await of('rateReminder')).toEqual([]);
    await move('Europe/Berlin');
    await run.run();
    expect(await of('rateReminder')).toHaveLength(3);
  });

  it('come once, however the time zone changes', async () => {
    const goal = await seedGoal(t.app, hid, account, { dueDate: '2026-12-18' });
    await seedRate(t.app, hid, goal, { startDate: '2026-12-15' });
    // Due at 23:30 on the 12th in UTC: the 13th in Berlin and in Kiritimati, the 12th in the west.
    const stale = await seedAccount(t.app, hid, {
      name: 'Depot',
      balanceUpdatedAt: new Date('2026-11-12T23:30:00Z'),
    });
    for (const timeZone of [
      'Europe/Berlin',
      'Pacific/Pago_Pago',
      'Pacific/Kiritimati',
      'Asia/Kathmandu',
      'Europe/Berlin',
    ]) {
      await move(timeZone);
      await run.run();
    }
    expect(await of('rateReminder')).toHaveLength(3);
    expect(await of('goalDue')).toHaveLength(3);
    const checks = await of('accountAttention');
    expect(checks.map((row) => row.subjectId)).toEqual([stale, stale, stale]);
  });

  it('name the day of the balance as it was in the household', async () => {
    await seedAccount(t.app, hid, { balanceUpdatedAt: new Date('2026-11-12T23:30:00Z') });
    await move('America/New_York');
    await run.run();
    expect((await of('accountAttention'))[0]?.params).toMatchObject({ date: '2026-11-12' });
  });

  it('are made for the time zones asked for only, and for a name nobody knows as for Berlin', async () => {
    await seedGoal(t.app, hid, account, { dueDate: '2026-12-18' });
    await move('Mars/Olympus_Mons');
    expect(await run.run(['Europe/Berlin'])).toMatchObject({ failed: 0 });
    expect(await of('goalDue')).toEqual([]);
    expect(await run.run(['Mars/Olympus_Mons'])).toMatchObject({ households: 1, failed: 0 });
    expect(await of('goalDue')).toHaveLength(3);
  });
});
