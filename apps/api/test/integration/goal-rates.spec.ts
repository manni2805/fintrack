import type { GoalInfo } from '@fintrack/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import type { WriteBody } from './booking-support.js';
import { RatesTestApp, type RateWriteBody } from './rate-support.js';
import { seedAccount, seedGoal, seedRate } from './support.js';
import { inTimeZone } from './time-zone.js';

/** The summary of the savings rates in every goal answer (S02, S03). */
describe('the savings rates of a goal answer', () => {
  inTimeZone('Pacific/Apia');
  const t = new RatesTestApp();
  let hid: string;
  let account: string;
  let goal: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    account = await seedAccount(t.app, hid);
    goal = await seedGoal(t.app, hid, account);
  });

  const read = async (person: 'admin' | 'viewer' = 'viewer', id = goal) =>
    (await t.send(person, 'get', `/goals/${id}`)).body as GoalInfo;

  it('has no rates', async () => {
    expect((await read()).rates).toEqual({ activeCount: 0, single: null });
  });

  it('names amount and rhythm of the only active rate; ended ones do not count', async () => {
    await seedRate(t.app, hid, goal, {
      amountCents: 4_500,
      rhythm: { type: 'custom', every: 2, unit: 'week' },
    });
    await seedRate(t.app, hid, goal, { status: 'ended', endedAt: '2026-12-01' });
    await seedRate(t.app, hid, await seedGoal(t.app, hid, account));
    expect((await read()).rates).toEqual({
      activeCount: 1,
      single: { amountCents: 4_500, rhythm: { type: 'custom', every: 2, unit: 'week' } },
    });
  });

  it('counts several active rates', async () => {
    await seedRate(t.app, hid, goal);
    await seedRate(t.app, hid, goal, { amountCents: 100 });
    expect((await read()).rates).toEqual({ activeCount: 2, single: null });
  });

  it('is null for a member who cannot see the rates', async () => {
    const household = await t.household({ rates: false });
    const goalId = await seedGoal(t.app, household, await seedAccount(t.app, household));
    await seedRate(t.app, household, goalId);
    expect((await read('viewer', goalId)).rates).toBeNull();
    expect((await read('admin', goalId)).rates).toMatchObject({ activeCount: 1 });
    const list = (await t.send('viewer', 'get', `/households/${household}/goals`))
      .body as GoalInfo[];
    expect(list.map(({ rates }) => rates)).toEqual([null]);
  });

  it('is in the lists of goals and in the answers of writes', async () => {
    await seedRate(t.app, hid, goal, { amountCents: 700 });
    const single = { activeCount: 1, single: { amountCents: 700, rhythm: { type: 'monthly' } } };
    const lists = [
      (await t.send('viewer', 'get', `/households/${hid}/goals`)).body as GoalInfo[],
      (await t.send('viewer', 'get', `/accounts/${account}/goals`)).body as GoalInfo[],
    ];
    for (const list of lists) expect(list[0]?.rates).toEqual(single);
    const booked = await t.send('editor', 'post', `/households/${hid}/bookings`).send({
      id: uuidv7(t.clock.now()),
      goalId: goal,
      type: 'in',
      amountCents: 100,
      bookingDate: '2026-12-14',
    });
    expect((booked.body as WriteBody).goals[0]?.rates).toEqual(single);
    const edited = await t.send('editor', 'patch', `/goals/${goal}`).send({ name: 'Auto' });
    expect((edited.body as GoalInfo).rates).toEqual(single);
  });

  it('counts a new rate in the answer of its write, and an ended one no more', async () => {
    const created = await t.send('editor', 'post', `/goals/${goal}/rates`).send({
      id: uuidv7(t.clock.now()),
      amountCents: 4_500,
      rhythm: { type: 'weekly' },
      startDate: '2026-12-20',
    });
    const body = created.body as RateWriteBody;
    expect(body.goals[0]?.rates).toEqual({
      activeCount: 1,
      single: { amountCents: 4_500, rhythm: { type: 'weekly' } },
    });
    const ended = await t.send('editor', 'post', `/rates/${body.rate.id}/end`).send({});
    expect((ended.body as RateWriteBody).goals[0]?.rates).toEqual({ activeCount: 0, single: null });
  });

  it('is a new goal without rates', async () => {
    const created = await t.send('editor', 'post', `/households/${hid}/goals`).send({
      id: uuidv7(t.clock.now()),
      name: 'Urlaub',
      icon: 'plane',
      accountId: account,
      targetCents: 100_000,
    });
    expect((created.body as GoalInfo).rates).toEqual({ activeCount: 0, single: null });
  });
});
