import { MAX_RATE_CENTS, type OverviewResponse, type RateRhythm } from '@fintrack/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Person } from './account-support.js';
import { BookingsTestApp } from './booking-support.js';
import { seedAccount, seedGoal, seedRate } from './support.js';

/** What the active savings rates put aside in a month (B23). */
describe('the savings rates per month of the overview', () => {
  const t = new BookingsTestApp();
  let hid: string;
  let account: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    account = await seedAccount(t.app, hid);
  });

  const read = async (person: Person = 'viewer', householdId = hid) => {
    await t.dataSource.query('UPDATE user_preferences SET page_views = $2 WHERE user_id = $1', [
      t.users[person].id,
      { [householdId]: { home: { ratesPerMonth: true } } },
    ]);
    const response = await t.send(person, 'get', `/households/${householdId}/overview`);
    expect(response.status).toBe(200);
    return (response.body as OverviewResponse).ratesPerMonth;
  };

  it('answers 0 for a household without savings rates', async () => {
    await seedGoal(t.app, hid, account);
    expect(await read()).toEqual({ totalCents: 0, goals: [] });
  });

  it('adds up the active rates of each goal, in the order of the list of goals', async () => {
    const seed = (name: string, dueDate: string | null) =>
      seedGoal(t.app, hid, account, { name, dueDate });
    const later = await seed('Auto', null);
    const first = await seed('Urlaub', '2027-07-01');
    const ended = await seed('Fahrrad', '2027-01-01');
    await seedRate(t.app, hid, later, { amountCents: 1_000 });
    await seedRate(t.app, hid, first, { amountCents: 2_000 });
    // It has not started yet, but it is active.
    await seedRate(t.app, hid, first, { amountCents: 300, startDate: '2027-02-01' });
    await seedRate(t.app, hid, ended, { status: 'ended', endedAt: '2026-12-01' });
    const other = await t.household();
    await seedRate(t.app, other, await seedGoal(t.app, other, await seedAccount(t.app, other)));

    expect(await read()).toEqual({
      totalCents: 3_300,
      goals: [
        { goalId: first, goalName: 'Urlaub', monthlyCents: 2_300 },
        { goalId: later, goalName: 'Auto', monthlyCents: 1_000 },
      ],
    });
  });

  it.each<[RateRhythm, number, number]>([
    [{ type: 'weekly' }, 1_200, 5_200],
    [{ type: 'monthly' }, 4_500, 4_500],
    [{ type: 'quarterly' }, 1_000, 333],
    [{ type: 'halfyearly' }, 1_000, 167],
    [{ type: 'yearly' }, 1_000, 83],
    [{ type: 'custom', every: 1, unit: 'day' }, 1_200, 36_500],
    [{ type: 'custom', every: 2, unit: 'week' }, 1_200, 2_600],
    [{ type: 'custom', every: 5, unit: 'month' }, 1_000, 200],
    [{ type: 'custom', every: 2, unit: 'year' }, 1_200, 50],
    // Exactly half a cent goes up.
    [{ type: 'yearly' }, 6, 1],
    [{ type: 'yearly' }, 5, 0],
  ])('brings %j of %i cents to %i a month', async (rhythm, amountCents, monthlyCents) => {
    const goal = await seedGoal(t.app, hid, account);
    await seedRate(t.app, hid, goal, { amountCents, rhythm });
    expect(await read()).toMatchObject({ totalCents: monthlyCents, goals: [{ monthlyCents }] });
  });

  it('rounds once at the end: the rates of a goal, and the total on its own', async () => {
    const goals = [await seedGoal(t.app, hid, account), await seedGoal(t.app, hid, account)];
    for (const goal of goals) {
      // A third and a sixth of a cent make half a cent.
      await seedRate(t.app, hid, goal, { amountCents: 1, rhythm: { type: 'quarterly' } });
      await seedRate(t.app, hid, goal, { amountCents: 1, rhythm: { type: 'halfyearly' } });
    }
    const rates = await read();
    expect(rates?.goals.map(({ monthlyCents }) => monthlyCents)).toEqual([1, 1]);
    expect(rates?.totalCents).toBe(1);
  });

  it('is exact above 2^31', async () => {
    const goal = await seedGoal(t.app, hid, account);
    for (let index = 0; index < 3; index++) {
      await seedRate(t.app, hid, goal, { amountCents: MAX_RATE_CENTS });
    }
    expect((await read())?.totalCents).toBe(3 * MAX_RATE_CENTS);
  });

  it.each([
    { goals: true, rates: false },
    { goals: false, rates: true },
    { goals: false, rates: false },
  ])('is null for a member when goals $goals, rates $rates are shared', async (sharing) => {
    const household = await t.household(sharing);
    const goal = await seedGoal(t.app, household, await seedAccount(t.app, household));
    await seedRate(t.app, household, goal);
    expect(await read('viewer', household)).toBeNull();
    expect(await read('editor', household)).toBeNull();
    expect(await read('admin', household)).toMatchObject({ totalCents: 4_500 });
  });
});
