import { randomUUID } from 'node:crypto';
import { type BookingInfo, type BookingPage, ErrorCode } from '@fintrack/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import type { Person } from './account-support.js';
import type { WriteBody } from './booking-support.js';
import { fieldCodes } from './goal-support.js';
import { RatesTestApp } from './rate-support.js';
import { seedAccount, seedBooking, seedGoal, seedRate } from './support.js';
import { inTimeZone } from './time-zone.js';

/** The bookings that savings rates made: their source and rate (S04, S05, B05). */
describe('bookings of savings rates', () => {
  inTimeZone('Pacific/Apia');
  const t = new RatesTestApp();
  let hid: string;
  let goal: string;
  let rate: string;
  let booking: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());

  const seedRated = async (householdId: string) => {
    const goalId = await seedGoal(t.app, householdId, await seedAccount(t.app, householdId));
    const rateId = await seedRate(t.app, householdId, goalId, {
      startDate: '2026-11-14',
      executedCount: 2,
      lastRunOn: '2026-12-14',
    });
    const bookingId = await seedBooking(t.app, householdId, goalId, {
      source: 'rate',
      rateId,
      bookingDate: '2026-12-14',
    });
    await seedBooking(t.app, householdId, goalId, {
      source: 'rate',
      rateId,
      bookingDate: '2026-11-14',
    });
    return { goalId, rateId, bookingId };
  };

  beforeEach(async () => {
    hid = await t.household();
    ({ goalId: goal, rateId: rate, bookingId: booking } = await seedRated(hid));
  });

  const list = (person: Person, query: string, householdId = hid) =>
    t.send(person, 'get', `/households/${householdId}/bookings?${query}`);
  const update = (values: object, id = booking) =>
    t.send('editor', 'patch', `/bookings/${id}`).send(values);

  it('answers the source and the rate of a booking', async () => {
    const read = await t.send('viewer', 'get', `/bookings/${booking}`);
    expect(read.body).toMatchObject({ source: 'rate', rateId: rate });
    const manual = await t.send('editor', 'post', `/households/${hid}/bookings`).send({
      id: uuidv7(t.clock.now()),
      goalId: goal,
      type: 'in',
      amountCents: 100,
      bookingDate: '2026-12-14',
    });
    expect((manual.body as WriteBody).booking).toMatchObject({ source: 'manual', rateId: null });
  });

  it('hides the rate from a member who cannot see the rates, but not the source', async () => {
    const household = await t.household({ rates: false });
    const { bookingId } = await seedRated(household);
    const read = await t.send('viewer', 'get', `/bookings/${bookingId}`);
    expect(read.body).toMatchObject({ source: 'rate', rateId: null });
    const page = (await list('viewer', '', household)).body as BookingPage;
    expect(page.items.map(({ rateId }) => rateId)).toEqual([null, null]);
    const admin = await t.send('admin', 'get', `/bookings/${bookingId}`);
    expect(admin.body).toMatchObject({ rateId: expect.any(String) });
  });

  it('filters by rate, also by several, and keeps a booking that was moved', async () => {
    const other = await seedRate(t.app, hid, goal);
    const moved = await seedBooking(
      t.app,
      hid,
      await seedGoal(t.app, hid, await seedAccount(t.app, hid)),
      { source: 'rate', rateId: other, bookingDate: '2026-12-01' },
    );
    await seedBooking(t.app, hid, goal, { amountCents: 1 });
    const one = (await list('viewer', `rateId=${rate}`)).body as BookingPage;
    expect(one.total).toBe(2);
    expect(one.items.every((item: BookingInfo) => item.rateId === rate)).toBe(true);
    const both = (await list('viewer', `rateId=${rate}&rateId=${other.toUpperCase()}`))
      .body as BookingPage;
    expect(both.total).toBe(3);
    expect(both.items.map(({ id }) => id)).toContain(moved);
    const combined = (await list('viewer', `rateId=${other}&goalId=${goal}`)).body as BookingPage;
    expect(combined.total).toBe(0);
  });

  it.each<[string, Person, () => Promise<string>]>([
    ['a missing rate', 'viewer', async () => randomUUID()],
    [
      'a rate of another household',
      'viewer',
      async () => (await seedRated(t.users.stranger.householdId)).rateId,
    ],
  ])('answers 404 for %s in the filter', async (_, person, rateId) => {
    const response = await list(person, `rateId=${await rateId()}`);
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
  });

  it('answers 404 for the filter by rate without access to the rates', async () => {
    const household = await t.household({ rates: false });
    const { rateId } = await seedRated(household);
    expect((await list('viewer', `rateId=${rateId}`, household)).status).toBe(404);
    expect((await list('admin', `rateId=${rateId}`, household)).status).toBe(200);
  });

  it('refuses a malformed rate in the filter', async () => {
    const response = await list('viewer', 'rateId=1');
    expect(response.status).toBe(400);
    expect(fieldCodes(response)).toEqual({ rateId: 'IS_UUID' });
  });

  it('keeps source and rate when a booking is edited or moved', async () => {
    const otherGoal = await seedGoal(t.app, hid, await seedAccount(t.app, hid));
    const response = await update({ amountCents: 1_234, goalId: otherGoal, note: 'Bonus' });
    expect(response.status).toBe(200);
    expect((response.body as WriteBody).booking).toMatchObject({
      goalId: otherGoal,
      source: 'rate',
      rateId: rate,
    });
    expect((await t.storedBookings(hid)).find(({ id }) => id === booking)).toMatchObject({
      source: 'rate',
      rateId: rate,
    });
  });

  it('refuses to move a booking onto another date of its rate that has one', async () => {
    const response = await update({ bookingDate: '2026-11-14' });
    expect(response.status).toBe(400);
    expect(fieldCodes(response)).toEqual({ bookingDate: 'RATE_DATE_TAKEN' });
    expect((await update({ bookingDate: '2026-12-13' })).status).toBe(200);
  });

  it('keeps source and rate when a booking is deleted and restored', async () => {
    expect((await t.send('editor', 'delete', `/bookings/${booking}`)).status).toBe(200);
    const restored = await t.send('editor', 'post', `/bookings/${booking}/restore`).send({});
    expect((restored.body as WriteBody).booking).toMatchObject({ source: 'rate', rateId: rate });
  });

  it('keeps the bookings as made by a rate once the rate is gone', async () => {
    await t.dataSource.query('DELETE FROM rate WHERE id = $1', [rate]);
    const read = await t.send('viewer', 'get', `/bookings/${booking}`);
    expect(read.body).toMatchObject({ source: 'rate', rateId: null });
  });
});
