import { MAX_SAVED_CENTS } from '@fintrack/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Rate } from '../../src/rates/rate.entity.js';
import { RatesTestApp } from './rate-support.js';
import { captureLogs, seedAccount, seedBooking, seedGoal, seedRate } from './support.js';
import { inTimeZone } from './time-zone.js';

/** Booking the due dates of one savings rate, as create, edit and the daily run do it. */
describe('booking the due dates of a savings rate', () => {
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
    goal = await seedGoal(t.app, hid, account, { targetCents: 1_000_000 });
  });

  const seed = (values: Partial<Rate> = {}) =>
    seedRate(t.app, hid, goal, { startDate: '2026-10-31', amountCents: 4_500, ...values });
  const stored = async (id: string) => (await t.storedRates(hid)).find((rate) => rate.id === id)!;
  /** The stored bookings by date: those of one run were made at the same time. */
  const byDate = async () =>
    (await t.storedBookings(hid)).sort((a, b) => a.bookingDate.localeCompare(b.bookingDate));
  const bookings = async () =>
    (await byDate()).map(({ bookingDate, amountCents, source, rateId }) => [
      bookingDate,
      amountCents,
      source,
      rateId,
    ]);

  it('books every due date up to today in order, as deposits of the rate by its creator', async () => {
    const id = await seed({ createdBy: t.users.editor.id });
    const run = await t.bookDue(hid, id, '2027-01-30');
    expect(run).toMatchObject({ booked: 3, ended: false, events: [] });
    const made = await byDate();
    expect(made.map(({ bookingDate }) => bookingDate)).toEqual([
      '2026-10-31',
      '2026-11-30',
      '2026-12-31',
    ]);
    for (const booking of made) {
      expect(booking).toMatchObject({
        goalId: goal,
        cycleNo: 1,
        type: 'in',
        amountCents: 4_500,
        note: null,
        source: 'rate',
        rateId: id,
        createdBy: t.users.editor.id,
        createdAt: t.clock.now(),
        editedAt: null,
        deletedAt: null,
      });
      expect(booking.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
    }
    expect(await stored(id)).toMatchObject({
      executedCount: 3,
      lastRunOn: '2026-12-31',
      status: 'active',
      endedAt: null,
    });
  });

  it('books a date once, however often it runs', async () => {
    const id = await seed();
    await t.bookDue(hid, id, '2026-12-14');
    expect(await t.bookDue(hid, id, '2026-12-14')).toMatchObject({ booked: 0 });
    await t.bookDue(hid, id, '2026-12-31');
    expect(await bookings()).toEqual([
      ['2026-10-31', 4_500, 'rate', id],
      ['2026-11-30', 4_500, 'rate', id],
      ['2026-12-31', 4_500, 'rate', id],
    ]);
    expect(await stored(id)).toMatchObject({ executedCount: 3, lastRunOn: '2026-12-31' });
  });

  it('books nothing before the start date', async () => {
    const id = await seed({ startDate: '2026-12-15' });
    expect(await t.bookDue(hid, id, '2026-12-14')).toMatchObject({ booked: 0, ended: false });
    expect(await t.storedBookings(hid)).toEqual([]);
    expect(await stored(id)).toMatchObject({ executedCount: 0, lastRunOn: null });
  });

  it('never books a date again that has a booking of the rate, also a deleted one', async () => {
    const id = await seed();
    const deleted = await seedBooking(t.app, hid, goal, {
      source: 'rate',
      rateId: id,
      bookingDate: '2026-10-31',
      deletedAt: t.clock.now(),
    });
    await t.bookDue(hid, id, '2026-11-30');
    expect(
      (await byDate()).map(({ id: bookingId, bookingDate }) => [bookingId, bookingDate]),
    ).toEqual([
      [deleted, '2026-10-31'],
      [expect.any(String), '2026-11-30'],
    ]);
    expect(await stored(id)).toMatchObject({ executedCount: 1, lastRunOn: '2026-11-30' });
  });

  it('books nothing for an ended rate', async () => {
    const id = await seed({ status: 'ended', endedAt: '2026-11-01' });
    expect(await t.bookDue(hid, id, '2026-12-14')).toMatchObject({ booked: 0, ended: false });
    expect(await t.storedBookings(hid)).toEqual([]);
  });

  it('ends after the number of deposits, on the day it notices', async () => {
    const id = await seed({ endRule: { type: 'count', count: 2 } });
    expect(await t.bookDue(hid, id, '2027-01-30')).toMatchObject({ booked: 2, ended: true });
    expect(await stored(id)).toMatchObject({
      executedCount: 2,
      lastRunOn: '2026-11-30',
      status: 'ended',
      endedAt: '2027-01-30',
    });
  });

  it('books up to the end date and ends once today has passed it', async () => {
    const id = await seed({ endRule: { type: 'date', date: '2026-12-31' } });
    expect(await t.bookDue(hid, id, '2026-12-31')).toMatchObject({ booked: 3, ended: false });
    expect((await stored(id)).status).toBe('active');
    expect(await t.bookDue(hid, id, '2027-01-01')).toMatchObject({ booked: 0, ended: true });
    expect(await stored(id)).toMatchObject({ status: 'ended', endedAt: '2027-01-01' });
    expect(await t.storedBookings(hid)).toHaveLength(3);
  });

  it('ends with the booking that reaches the goal and reports it', async () => {
    const reachable = await seedGoal(t.app, hid, account, { targetCents: 10_000 });
    await seedBooking(t.app, hid, reachable, { amountCents: 1_000 });
    const id = await seedRate(t.app, hid, reachable, {
      startDate: '2026-10-31',
      amountCents: 4_500,
      endRule: { type: 'goal' },
    });
    const run = await t.bookDue(hid, id, '2027-03-31');
    expect(run).toMatchObject({
      booked: 2,
      ended: true,
      events: [{ type: 'goalReached', goalId: reachable, cycleNo: 1 }],
    });
    expect(await stored(id)).toMatchObject({ executedCount: 2, endedAt: '2027-03-31' });
  });

  it('ends without a booking when the goal is reached before a date, also a repeating one', async () => {
    const repeating = await seedGoal(t.app, hid, account, {
      targetCents: 10_000,
      repeatRule: { type: 'yearly' },
    });
    await seedBooking(t.app, hid, repeating, { amountCents: 10_000 });
    const id = await seedRate(t.app, hid, repeating, {
      startDate: '2026-12-14',
      endRule: { type: 'goal' },
    });
    expect(await t.bookDue(hid, id, '2026-12-14')).toMatchObject({ booked: 0, ended: true });
    expect(await stored(id)).toMatchObject({ executedCount: 0, lastRunOn: null, status: 'ended' });
    expect(await t.storedBookings(hid)).toHaveLength(1);
  });

  it('keeps going past the target without the end rule of the goal', async () => {
    const small = await seedGoal(t.app, hid, account, { targetCents: 5_000 });
    const id = await seedRate(t.app, hid, small, { startDate: '2026-10-31' });
    const run = await t.bookDue(hid, id, '2026-12-31');
    expect(run).toMatchObject({
      booked: 3,
      ended: false,
      events: [{ type: 'goalReached', goalId: small, cycleNo: 1 }],
    });
  });

  it('ends when the deposit would save too much, and logs it without amounts', async () => {
    await seedBooking(t.app, hid, goal, { amountCents: MAX_SAVED_CENTS - 4_000 });
    const id = await seed({ amountCents: 4_321 });
    let run: unknown;
    const logs = await captureLogs(async () => {
      run = await t.bookDue(hid, id, '2026-12-14');
    });
    expect(run).toMatchObject({ booked: 0, ended: true });
    expect(await stored(id)).toMatchObject({ status: 'ended', endedAt: '2026-12-14' });
    expect(logs).toContain('ended');
    expect(logs).not.toMatch(/4321|4,321|99999/);
  });

  it('books in the name of nobody once the creator deleted the account', async () => {
    const id = await seed({ createdBy: null, startDate: '2026-12-14' });
    await t.bookDue(hid, id, '2026-12-14');
    expect(await t.storedBookings(hid)).toMatchObject([{ createdBy: null, rateId: id }]);
  });
});
