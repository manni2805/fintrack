import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NotificationsTestApp } from './notification-support.js';
import { seedAccount, seedGoal, seedRate } from './support.js';

/**
 * A notification whose goal, rate or account is deleted goes with it, in the transaction of the
 * deletion (ADR 0026): the bell never leads to something that is gone.
 */
describe('notifications of what is deleted', () => {
  const t = new NotificationsTestApp();
  let hid: string;
  let account: string;
  let goal: string;
  let rate: string;
  let otherGoal: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    account = await seedAccount(t.app, hid);
    goal = await seedGoal(t.app, hid, account);
    rate = await seedRate(t.app, hid, goal);
    otherGoal = await seedGoal(t.app, hid, account);
  });

  const kinds = async () =>
    (await t.storedNotifications())
      .filter((row) => row.householdId === hid)
      .map((row) => `${row.kind} ${row.subjectId}`)
      .sort();

  it('deletes those of a deleted goal and of its savings rates', async () => {
    for (const person of ['admin', 'viewer'] as const) {
      await t.seedNotification(person, hid, {
        kind: 'goalDue',
        subjectId: goal,
        target: { goalId: goal },
      });
      await t.seedNotification(person, hid, {
        kind: 'rateReminder',
        subjectId: rate,
        target: { goalId: goal },
      });
      await t.seedNotification(person, hid, {
        kind: 'goalReached',
        subjectId: otherGoal,
        target: { goalId: otherGoal },
      });
    }
    expect((await t.send('admin', 'delete', `/goals/${goal}`)).status).toBe(204);
    expect(await kinds()).toEqual([`goalReached ${otherGoal}`, `goalReached ${otherGoal}`]);
  });

  it('deletes those of a deleted account, and keeps them when the deletion is refused', async () => {
    const empty = await seedAccount(t.app, hid);
    for (const id of [account, empty]) {
      await t.seedNotification('editor', hid, {
        kind: 'accountAttention',
        subjectId: id,
        target: { accountId: id },
      });
    }
    // The account still has goals.
    expect((await t.send('admin', 'delete', `/accounts/${account}`)).status).toBe(409);
    expect(await kinds()).toEqual(
      [`accountAttention ${account}`, `accountAttention ${empty}`].sort(),
    );
    expect((await t.send('admin', 'delete', `/accounts/${empty}`)).status).toBe(204);
    expect(await kinds()).toEqual([`accountAttention ${account}`]);
  });
});
