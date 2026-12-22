import { HOME_SECTIONS, type OverviewFacts, type OverviewResponse } from '@fintrack/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Person } from './account-support.js';
import { BookingsTestApp } from './booking-support.js';
import { seedAccount, seedBooking, seedGoal } from './support.js';

/** What S01 needs for its menu and its welcome, whatever the member switched off (B23). */
describe('the facts of the overview', () => {
  const t = new BookingsTestApp();
  let hid: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
  });

  const read = async (person: Person, visible: boolean, household: string) => {
    const home = Object.fromEntries(HOME_SECTIONS.map((section) => [section, visible]));
    const chosen = await t
      .send(person, 'patch', '/me/preferences')
      .send({ pageViews: { [household]: { home } } });
    expect(chosen.status).toBe(200);
    const response = await t.send(person, 'get', `/households/${household}/overview`);
    expect(response.status).toBe(200);
    return response.body as OverviewResponse;
  };
  /** The facts, which are the same with every section on and with every section off. */
  const facts = async (person: Person, household = hid): Promise<OverviewFacts> => {
    const off = await read(person, false, household);
    const on = await read(person, true, household);
    expect(off.facts).toEqual(on.facts);
    return off.facts;
  };

  it('are zeros for an empty household', async () => {
    expect(await facts('viewer')).toEqual({ accountCount: 0, goalCount: 0, hasSavings: false });
  });

  it('count the accounts and goals of this household only', async () => {
    const account = await seedAccount(t.app, hid);
    await seedAccount(t.app, hid);
    await seedGoal(t.app, hid, account);
    const other = await t.household();
    const foreign = await seedGoal(t.app, other, await seedAccount(t.app, other));
    await seedBooking(t.app, other, foreign);
    expect(await facts('viewer')).toEqual({ accountCount: 2, goalCount: 1, hasSavings: false });
  });

  it('see savings only in the current cycle, without deleted bookings', async () => {
    const goal = await seedGoal(t.app, hid, await seedAccount(t.app, hid), {
      cycleNo: 2,
      repeatRule: { type: 'yearly' },
    });
    await seedBooking(t.app, hid, goal, { cycleNo: 1, amountCents: 5_000 });
    await seedBooking(t.app, hid, goal, { cycleNo: 2, deletedAt: t.clock.now() });
    await seedBooking(t.app, hid, goal, { cycleNo: 2, amountCents: 300 });
    await seedBooking(t.app, hid, goal, { cycleNo: 2, type: 'out', amountCents: 300 });
    expect((await facts('viewer')).hasSavings).toBe(false);
    await seedBooking(t.app, hid, goal, { cycleNo: 2, amountCents: 1 });
    expect((await facts('viewer')).hasSavings).toBe(true);
  });

  it.each([
    [
      { goals: true, balances: false },
      { accountCount: null, goalCount: 1, hasSavings: true },
    ],
    [
      { goals: false, balances: true },
      { accountCount: 1, goalCount: null, hasSavings: null },
    ],
    [
      { goals: false, balances: false },
      { accountCount: null, goalCount: null, hasSavings: null },
    ],
  ])('are null for what is not shared: %o', async (sharing, expected) => {
    const household = await t.household(sharing);
    const goal = await seedGoal(t.app, household, await seedAccount(t.app, household));
    await seedBooking(t.app, household, goal);
    expect(await facts('viewer', household)).toEqual(expected);
    expect(await facts('admin', household)).toEqual({
      accountCount: 1,
      goalCount: 1,
      hasSavings: true,
    });
  });
});
