import {
  type HouseholdMembership,
  MAX_BOOKING_CENTS,
  type OverviewResponse,
} from '@fintrack/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OverviewService } from '../../src/overview/overview.service.js';
import type { Person } from './account-support.js';
import { BookingsTestApp } from './booking-support.js';
import { seedAccount, seedBooking, seedGoal } from './support.js';
import { inTimeZone } from './time-zone.js';

const NOW = new Date('2026-12-14T09:00:00.000Z');
const ADMIN: HouseholdMembership = {
  isPrivate: false,
  role: 'admin',
  canEdit: true,
  shareGoals: true,
  shareRates: true,
  shareBalances: true,
  shareExemption: true,
};

/** The sections of the overview that go back some months (B23). */
describe('the months of the overview', () => {
  // The time zone of the process decides nothing.
  inTimeZone('Pacific/Apia');
  const t = new BookingsTestApp();
  let hid: string;
  let goal: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    goal = await seedGoal(t.app, hid, await seedAccount(t.app, hid));
  });

  const showMonths = (person: Person, householdId: string) =>
    t.dataSource.query('UPDATE user_preferences SET page_views = $2 WHERE user_id = $1', [
      t.users[person].id,
      { [householdId]: { home: { depositsPerMonth: true, savedOverTime: true } } },
    ]);
  /** The overview at another time; past the end of every session, so without a request. */
  const readAt = async (time: string): Promise<OverviewResponse> => {
    await showMonths('admin', hid);
    t.clock.set(new Date(time));
    try {
      return await t.app.get(OverviewService).read({
        householdId: hid,
        userId: t.users.admin.id,
        membership: ADMIN,
      });
    } finally {
      t.clock.set(NOW);
    }
  };
  const read = async (person: Person = 'viewer', householdId = hid): Promise<OverviewResponse> => {
    await showMonths(person, householdId);
    const response = await t.send(person, 'get', `/households/${householdId}/overview`);
    expect(response.status).toBe(200);
    return response.body as OverviewResponse;
  };
  const book = (bookingDate: string, amountCents: number, values = {}) =>
    seedBooking(t.app, hid, goal, { bookingDate, amountCents, ...values });

  describe('deposits per month', () => {
    const deposits = async () =>
      (await read()).depositsPerMonth?.map(({ month, depositCents, withdrawalCents }) => [
        month,
        depositCents,
        withdrawalCents,
      ]);

    it('answers this month and the five before, those without bookings with 0', async () => {
      await book('2026-06-30', 1);
      await book('2026-07-01', 10);
      await book('2026-09-30', 100);
      await book('2026-10-01', 1_000);
      await book('2026-10-31', 2_000);
      await book('2026-10-15', 500, { type: 'out' });
      await book('2026-12-14', 30_000);
      expect(await deposits()).toEqual([
        ['2026-07', 10, 0],
        ['2026-08', 0, 0],
        ['2026-09', 100, 0],
        ['2026-10', 3_000, 500],
        ['2026-11', 0, 0],
        ['2026-12', 30_000, 0],
      ]);
    });

    it('answers six zeros for an empty household', async () => {
      const { depositsPerMonth } = await read('viewer', await t.household());
      expect(depositsPerMonth).toHaveLength(6);
      expect(depositsPerMonth).toContainEqual({
        month: '2026-12',
        depositCents: 0,
        withdrawalCents: 0,
      });
    });

    it('counts completed cycles, but neither deleted bookings nor other households', async () => {
      await book('2026-11-02', 700, { cycleNo: 1 });
      await book('2026-11-02', 9_999, { deletedAt: t.clock.now() });
      const other = await t.household();
      const foreign = await seedGoal(t.app, other, await seedAccount(t.app, other));
      await seedBooking(t.app, other, foreign, { bookingDate: '2026-11-02' });
      expect((await deposits())?.[4]).toEqual(['2026-11', 700, 0]);
    });

    it('is the same as "Paid in" for this month', async () => {
      await book('2026-12-31', 800);
      await book('2027-01-01', 4_000);
      const { paidIn, depositsPerMonth } = await read();
      expect(depositsPerMonth?.at(-1)).toMatchObject({
        month: paidIn?.month,
        depositCents: paidIn?.totalCents,
      });
    });

    it('is exact above 2^31', async () => {
      for (let index = 0; index < 3; index++) await book('2026-12-01', MAX_BOOKING_CENTS);
      expect((await deposits())?.at(-1)).toEqual(['2026-12', 3 * MAX_BOOKING_CENTS, 0]);
    });

    it.each([
      // Winter time: midnight in Berlin is 23:00 UTC.
      ['2026-12-31T22:30:00.000Z', '2026-12'],
      ['2026-12-31T23:30:00.000Z', '2027-01'],
      // Summer time: it is 22:00 UTC.
      ['2027-06-30T21:30:00.000Z', '2027-06'],
      ['2027-06-30T23:30:00.000Z', '2027-07'],
      // The month in which the clocks change, and a leap day.
      ['2027-03-31T22:30:00.000Z', '2027-04'],
      ['2028-02-29T22:30:00.000Z', '2028-02'],
      ['2028-02-29T23:30:00.000Z', '2028-03'],
    ])('takes the month in Europe/Berlin at %s', async (time, month) => {
      const { depositsPerMonth } = await readAt(time);
      expect(depositsPerMonth?.at(-1)?.month).toBe(month);
    });

    it('has the leap day in February', async () => {
      await book('2028-02-29', 290);
      await book('2028-03-01', 1);
      const { depositsPerMonth } = await readAt('2028-03-01T09:00:00.000Z');
      expect(depositsPerMonth?.slice(-2)).toEqual([
        { month: '2028-02', depositCents: 290, withdrawalCents: 0 },
        { month: '2028-03', depositCents: 1, withdrawalCents: 0 },
      ]);
    });
  });
});
