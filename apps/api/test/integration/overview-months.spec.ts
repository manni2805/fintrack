import {
  type HouseholdMembership,
  MAX_BOOKING_CENTS,
  type OverviewResponse,
} from '@fintrack/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OverviewService } from '../../src/overview/overview.service.js';
import { uuidv7 } from '../../src/common/uuid.js';
import type { Person } from './account-support.js';
import { BookingsTestApp, type WriteBody } from './booking-support.js';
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

  describe('saved over time', () => {
    /** The last totals, of the answer at another time or now. */
    const totals = ({ savedOverTime }: OverviewResponse, count: number) =>
      savedOverTime?.slice(-count).map(({ totalCents }) => totalCents);

    it('answers the end of the last twelve months, this month as it is now', async () => {
      await book('2020-02-29', 1);
      await book('2026-01-31', 10);
      await book('2026-02-01', 100);
      await book('2026-10-31', 1_000);
      await book('2026-11-01', 200, { type: 'out' });
      await book('2026-12-14', 5_000);
      const { savedOverTime, saved } = await read();
      expect(savedOverTime?.map(({ month }) => month)).toEqual([
        ...['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'],
        ...['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'],
      ]);
      expect(savedOverTime?.map(({ totalCents }) => totalCents)).toEqual([
        ...[11, 111, 111, 111, 111, 111, 111, 111, 111, 1_111, 911, 5_911],
      ]);
      expect(saved?.totalCents).toBe(5_911);
    });

    it('answers twelve zeros for an empty household', async () => {
      const { savedOverTime } = await read('viewer', await t.household());
      expect(savedOverTime).toHaveLength(12);
      expect(savedOverTime?.every(({ totalCents }) => totalCents === 0)).toBe(true);
    });

    it('ends with the saved amount of the key figures for restarted and reached goals', async () => {
      const send = async (values: object) => {
        const response = await t.send('admin', 'post', `/households/${hid}/bookings`).send({
          id: uuidv7(t.clock.now()),
          ...values,
        });
        expect(response.status).toBe(201);
        return (response.body as WriteBody).events.map(({ type }) => type);
      };
      const account = await seedAccount(t.app, hid);
      const yearly = await seedGoal(t.app, hid, account, {
        targetCents: 50_000,
        repeatRule: { type: 'yearly' },
      });
      const cycle = { goalId: yearly, amountCents: 50_000 };
      expect(await send({ ...cycle, type: 'in', bookingDate: '2026-08-10' })).toEqual([
        'goalReached',
      ]);
      // The payout completes the cycle: what was saved in summer is not saved any more.
      expect(await send({ ...cycle, type: 'out', bookingDate: '2026-10-05' })).toEqual([
        'cycleRestarted',
      ]);
      await send({ goalId: yearly, type: 'in', amountCents: 700, bookingDate: '2026-11-20' });
      // Another goal is reached and stays so.
      await book('2026-09-01', 100_000);
      await book('2026-09-01', 9_999, { deletedAt: t.clock.now() });

      const overview = await read();
      expect(totals(overview, 6)).toEqual([0, 50_000, 150_000, 100_000, 100_700, 100_700]);
      expect(overview.saved?.totalCents).toBe(100_700);
      // The goal does not repeat any more: its completed cycle still counts in summer only.
      await t.dataSource.query(`UPDATE goal SET repeat_rule = '{"type":"none"}' WHERE id = $1`, [
        yearly,
      ]);
      expect((await read()).savedOverTime).toEqual(overview.savedOverTime);
    });

    it('counts a booking dated tomorrow like the key figures', async () => {
      await book('2026-12-31', 100);
      await book('2027-01-01', 20);
      const overview = await readAt('2026-12-31T22:30:00.000Z');
      expect(overview.saved?.totalCents).toBe(120);
      expect(totals(overview, 2)).toEqual([0, 120]);
      // An hour later it is January in Berlin.
      expect(totals(await readAt('2026-12-31T23:30:00.000Z'), 3)).toEqual([0, 100, 120]);
    });

    it('has the leap day in February', async () => {
      await book('2028-02-29', 290);
      await book('2028-03-01', 1);
      expect(totals(await readAt('2028-03-01T09:00:00.000Z'), 3)).toEqual([0, 290, 291]);
    });

    it('is exact above 2^31', async () => {
      const other = await seedGoal(t.app, hid, await seedAccount(t.app, hid));
      await book('2026-11-30', MAX_BOOKING_CENTS);
      await seedBooking(t.app, hid, other, {
        bookingDate: '2026-12-01',
        amountCents: MAX_BOOKING_CENTS,
      });
      expect(totals(await read(), 3)).toEqual([0, MAX_BOOKING_CENTS, 2 * MAX_BOOKING_CENTS]);
    });
  });
});
