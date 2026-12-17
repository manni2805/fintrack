import { randomUUID } from 'node:crypto';
import { ErrorCode, type OverviewResponse } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Person } from './account-support.js';
import { BookingsTestApp } from './booking-support.js';
import { seedAccount, seedBooking, seedGoal } from './support.js';

const DAY = 24 * 60 * 60 * 1000;

/** The start page (S01). The clock of the tests stands at 14 December 2026. */
describe('GET /api/households/:hid/overview', () => {
  const t = new BookingsTestApp();
  let hid: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
  });

  const read = (person: Person, householdId = hid) =>
    t.send(person, 'get', `/households/${householdId}/overview`);
  const overview = async (person: Person, householdId = hid): Promise<OverviewResponse> => {
    const response = await read(person, householdId);
    expect(response.status).toBe(200);
    return response.body as OverviewResponse;
  };

  describe('who may read it', () => {
    it('needs a session', async () => {
      const response = await request(t.server).get(`/api/households/${hid}/overview`);
      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
    });

    it('answers the same 404 for another household, a missing and a malformed id', async () => {
      for (const [person, id] of [
        ['stranger', hid],
        ['admin', t.users.editor.householdId],
        ['admin', randomUUID()],
        ['admin', 'not-a-uuid'],
      ] as const) {
        const response = await read(person, id);
        expect(response.status).toBe(404);
        expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND, params: {} });
      }
    });

    it('answers the only member of a private household', async () => {
      const own = t.users.stranger.householdId;
      await seedAccount(t.app, own, { balanceCents: 1_234 });
      expect(await overview('stranger', own)).toMatchObject({
        balance: { totalCents: 1_234, accountCount: 1 },
        saved: { totalCents: 0, goalCount: 0 },
      });
    });
  });

  it('answers zeros for an empty household', async () => {
    for (const person of ['admin', 'editor', 'viewer'] as const) {
      expect(await overview(person)).toEqual({
        balance: { totalCents: 0, accountCount: 0, oldestUpdatedAt: null },
        saved: { totalCents: 0, goalCount: 0 },
        paidIn: { month: '2026-12', totalCents: 0 },
      });
    }
  });

  describe('for each combination of the switches', () => {
    it.each([
      { goals: true, rates: true, balances: true },
      { goals: true, rates: true, balances: false },
      { goals: true, rates: false, balances: true },
      { goals: true, rates: false, balances: false },
      { goals: false, rates: true, balances: true },
      { goals: false, rates: true, balances: false },
      { goals: false, rates: false, balances: true },
      { goals: false, rates: false, balances: false },
    ])(
      'shows a member goals $goals, rates $rates, balances $balances, an admin everything',
      async (sharing) => {
        const household = await t.household(sharing);
        const account = await seedAccount(t.app, household, { balanceCents: 70_000 });
        const goal = await seedGoal(t.app, household, account);
        await seedBooking(t.app, household, goal, { amountCents: 4_500 });

        for (const person of ['admin', 'editor', 'viewer'] as const) {
          const sees = (area: keyof typeof sharing) => person === 'admin' || sharing[area];
          expect(await overview(person, household)).toEqual({
            balance: sees('balances')
              ? {
                  totalCents: 70_000,
                  accountCount: 1,
                  oldestUpdatedAt: t.clock.now().toISOString(),
                }
              : null,
            saved: sees('goals') ? { totalCents: 4_500, goalCount: 1 } : null,
            paidIn: sees('goals') ? { month: '2026-12', totalCents: 4_500 } : null,
          });
        }
      },
    );
  });

  describe('the total balance', () => {
    it('adds up the accounts of this household and says when the oldest balance was set', async () => {
      const oldest = new Date(t.clock.now().getTime() - 40 * DAY);
      await seedAccount(t.app, hid, { balanceCents: 250_000 });
      await seedAccount(t.app, hid, { balanceCents: -70_050, balanceUpdatedAt: oldest });
      await seedAccount(t.app, await t.household(), {
        balanceCents: 999,
        balanceUpdatedAt: new Date(0),
      });
      expect((await overview('viewer')).balance).toEqual({
        totalCents: 179_950,
        accountCount: 2,
        oldestUpdatedAt: oldest.toISOString(),
      });
    });

    it('is exact with the most accounts and the highest balance', async () => {
      for (let index = 0; index < 100; index++) {
        await seedAccount(t.app, hid, { balanceCents: 99_999_999_999 });
      }
      expect((await overview('viewer')).balance).toMatchObject({
        totalCents: 9_999_999_999_900,
        accountCount: 100,
      });
    });
  });

  describe('saved and paid in', () => {
    let account: string;
    beforeEach(async () => {
      account = await seedAccount(t.app, hid);
    });

    it('counts the current cycle as saved, and every deposit of the month as paid in', async () => {
      const bike = await seedGoal(t.app, hid, account, {
        cycleNo: 2,
        repeatRule: { type: 'yearly' },
      });
      const trip = await seedGoal(t.app, hid, account);
      await seedGoal(t.app, hid, account);
      // A completed cycle of this month: paid in, but no longer saved.
      await seedBooking(t.app, hid, bike, { cycleNo: 1, amountCents: 30_000 });
      await seedBooking(t.app, hid, bike, { cycleNo: 1, type: 'out', amountCents: 30_000 });
      await seedBooking(t.app, hid, bike, { amountCents: 2_000 });
      await seedBooking(t.app, hid, trip, { amountCents: 500, bookingDate: '2026-11-30' });
      await seedBooking(t.app, hid, trip, { type: 'out', amountCents: 100 });
      // Deleted bookings count nowhere, nor do those of another household.
      await seedBooking(t.app, hid, trip, { amountCents: 7_777, deletedAt: t.clock.now() });
      const other = await t.household();
      const foreign = await seedGoal(t.app, other, await seedAccount(t.app, other));
      await seedBooking(t.app, other, foreign, { amountCents: 8_888 });

      expect(await overview('viewer')).toMatchObject({
        saved: { totalCents: 2_400, goalCount: 3 },
        paidIn: { month: '2026-12', totalCents: 32_000 },
      });
    });

    it('takes the booking date, from the first to the last day of the month', async () => {
      const goal = await seedGoal(t.app, hid, account);
      for (const [bookingDate, amountCents] of [
        ['2025-12-14', 1],
        ['2026-11-30', 10],
        ['2026-12-01', 100],
        ['2026-12-31', 1_000],
        ['2027-01-01', 10_000],
      ] as const) {
        await seedBooking(t.app, hid, goal, { bookingDate, amountCents });
      }
      expect((await overview('viewer')).paidIn).toEqual({ month: '2026-12', totalCents: 1_100 });
    });
  });
});
