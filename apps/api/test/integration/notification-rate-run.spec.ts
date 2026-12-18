import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RatesRun } from '../../src/rates/rates-run.js';
import { NotificationsTestApp } from './notification-support.js';
import { seedAccount, seedGoal, seedRate } from './support.js';

/**
 * What the daily run of the savings rates tells (ADR 0026): one `rateExecuted` per rate and run for the
 * deposits it books, and `goalReached` for everybody when a deposit reaches the goal, in the transaction of the
 * booking.
 */
describe('the notifications of the savings rates run', () => {
  const t = new NotificationsTestApp();
  let run: RatesRun;

  beforeAll(async () => {
    await t.start();
    run = t.app.get(RatesRun);
  });
  afterAll(() => t.stop());
  beforeEach(async () => {
    // Each test starts with no rate that is due.
    await t.dataSource.query(`UPDATE rate SET status = 'ended', ended_at = '2026-12-01'`);
  });

  const setUp = async (sharing: Parameters<NotificationsTestApp['household']>[0] = {}) => {
    const hid = await t.household(sharing);
    const goal = await seedGoal(t.app, hid, await seedAccount(t.app, hid), {
      name: 'Kaution',
      targetCents: 100_000,
    });
    return { hid, goal };
  };
  const of = async (householdId: string, kind: string) =>
    (await t.storedNotifications()).filter(
      (row) => row.householdId === householdId && row.kind === kind,
    );

  it('tells every member once per rate and run: about the last deposit, with how many it caught up', async () => {
    const { hid, goal } = await setUp();
    const rate = await seedRate(t.app, hid, goal, {
      amountCents: 25_000,
      startDate: '2026-10-14',
      createdBy: t.users.editor.id,
    });
    // The API was down: 14 October, 14 November and 14 December are booked in one run.
    expect(await run.run()).toMatchObject({ booked: 3 });

    const rows = await of(hid, 'rateExecuted');
    expect(t.people(rows)).toEqual(['admin', 'editor', 'viewer']);
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row).toMatchObject({
        subjectId: rate,
        aboutDate: '2026-12-14',
        params: {
          goalName: 'Kaution',
          amountCents: 25_000,
          date: '2026-12-14',
          count: 3,
          totalCents: 75_000,
        },
        target: { goalId: goal },
      });
    }
    expect(await of(hid, 'goalReached')).toEqual([]);

    // Nothing is due any more, and nothing is told twice.
    expect(await run.run()).toMatchObject({ booked: 0 });
    expect(await of(hid, 'rateExecuted')).toHaveLength(3);
  });

  it('tells of a single deposit without a count', async () => {
    const { hid, goal } = await setUp();
    await seedRate(t.app, hid, goal, { amountCents: 25_000, startDate: '2026-12-14' });
    await run.run();
    const rows = await of(hid, 'rateExecuted');
    expect(rows).toHaveLength(3);
    expect(rows[0]!.params).toEqual({
      goalName: 'Kaution',
      amountCents: 25_000,
      date: '2026-12-14',
    });
  });

  it('tells everybody, the creator of the rate too, when it reaches the goal', async () => {
    const { hid, goal } = await setUp();
    await seedRate(t.app, hid, goal, {
      amountCents: 100_000,
      startDate: '2026-12-14',
      createdBy: t.users.editor.id,
    });
    await run.run();
    const rows = await of(hid, 'goalReached');
    expect(t.people(rows)).toEqual(['admin', 'editor', 'viewer']);
    expect(rows[0]).toMatchObject({
      subjectId: goal,
      aboutDate: '2026-12-14',
      params: { goalName: 'Kaution', amountCents: 100_000 },
    });
  });

  it('tells only admins about deposits while the rates are not shared', async () => {
    const { hid, goal } = await setUp({ rates: false });
    await seedRate(t.app, hid, goal, { amountCents: 100_000, startDate: '2026-12-14' });
    await run.run();
    expect(t.people(await of(hid, 'rateExecuted'))).toEqual(['admin']);
    expect(t.people(await of(hid, 'goalReached'))).toEqual(['admin', 'editor', 'viewer']);
  });
});
