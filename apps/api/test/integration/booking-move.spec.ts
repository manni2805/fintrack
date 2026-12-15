import { randomUUID } from 'node:crypto';
import { MAX_SAVED_CENTS } from '@fintrack/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BookingsTestApp, type WriteBody } from './booking-support.js';
import { fieldCodes } from './goal-support.js';
import { seedAccount, seedBooking, seedGoal } from './support.js';

/** An edit can move a booking to another goal of the household (B05). */
describe('moving a booking to another goal', () => {
  const t = new BookingsTestApp();
  let hid: string;
  let account: string;
  let from: string;
  let to: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    account = await seedAccount(t.app, hid);
    from = await seedGoal(t.app, hid, account, { targetCents: 10_000 });
    to = await seedGoal(t.app, hid, account, { targetCents: 10_000, cycleNo: 3 });
  });

  const move = (id: string, values: object) =>
    t.send('editor', 'patch', `/bookings/${id}`).send({ goalId: to, ...values });
  const saved = async (goalId: string) =>
    ((await t.send('admin', 'get', `/goals/${goalId}`)).body as { savedCents: number }).savedCents;

  it('moves a deposit into the current cycle of the other goal and answers both goals', async () => {
    const id = await seedBooking(t.app, hid, from, { amountCents: 1_000 });
    const response = await move(id, { goalId: to.toUpperCase() });
    expect(response.status).toBe(200);
    const { booking, goals, events } = response.body as WriteBody;
    expect(booking).toMatchObject({ goalId: to, cycleNo: 3, amountCents: 1_000 });
    expect(booking.editedAt).not.toBeNull();
    expect(goals.map(({ id: goalId, savedCents }) => [goalId, savedCents])).toEqual([
      [to, 1_000],
      [from, 0],
    ]);
    expect(events).toEqual([]);
  });

  it('moves and changes the amount at once', async () => {
    const id = await seedBooking(t.app, hid, from, { amountCents: 1_000 });
    await move(id, { amountCents: 250 });
    expect([await saved(from), await saved(to)]).toEqual([0, 250]);
  });

  it('refuses to take a deposit from a goal that has paid it out, at the goal', async () => {
    const id = await seedBooking(t.app, hid, from, { amountCents: 1_000 });
    await seedBooking(t.app, hid, from, { type: 'out', amountCents: 600 });
    const response = await move(id, {});
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      errors: { goalId: { code: 'DEPOSIT_ALREADY_WITHDRAWN', params: { minCents: 600 } } },
    });
    expect([await saved(from), await saved(to)]).toEqual([400, 0]);
  });

  it('refuses to move a withdrawal to a goal with less money, at the amount', async () => {
    await seedBooking(t.app, hid, from, { amountCents: 1_000 });
    const id = await seedBooking(t.app, hid, from, { type: 'out', amountCents: 500 });
    await seedBooking(t.app, hid, to, { amountCents: 300 });
    const response = await move(id, {});
    expect(response.body).toMatchObject({
      errors: { amountCents: { code: 'WITHDRAWAL_EXCEEDS_SAVED', params: { maxCents: 300 } } },
    });
    expect((await move(id, { amountCents: 300 })).status).toBe(200);
    expect([await saved(from), await saved(to)]).toEqual([1_000, 0]);
  });

  it('refuses more than the largest amount at either goal', async () => {
    // Without its withdrawal the goal it leaves would have too much.
    await seedBooking(t.app, hid, from, { amountCents: MAX_SAVED_CENTS });
    const withdrawal = await seedBooking(t.app, hid, from, { type: 'out', amountCents: 10 });
    const deposit = await seedBooking(t.app, hid, from, { amountCents: 10 });
    await seedBooking(t.app, hid, to, { amountCents: 10 });
    expect(fieldCodes(await move(withdrawal, {}))).toEqual({ goalId: 'SAVED_TOO_HIGH' });
    // With the deposit the other goal would.
    const full = await seedGoal(t.app, hid, account);
    await seedBooking(t.app, hid, full, { amountCents: MAX_SAVED_CENTS });
    expect(fieldCodes(await move(deposit, { goalId: full }))).toEqual({
      amountCents: 'SAVED_TOO_HIGH',
    });
    expect([await saved(from), await saved(to), await saved(full)]).toEqual([
      MAX_SAVED_CENTS,
      10,
      MAX_SAVED_CENTS,
    ]);
  });

  it('reaches the other goal, and completes its cycle with a withdrawal', async () => {
    await seedBooking(t.app, hid, to, { amountCents: 9_000 });
    const deposit = await seedBooking(t.app, hid, from, { amountCents: 1_000 });
    expect((await move(deposit, {})).body).toMatchObject({
      events: [{ type: 'goalReached', goalId: to, cycleNo: 3 }],
    });
    const repeating = await seedGoal(t.app, hid, account, { repeatRule: { type: 'weekly' } });
    await seedBooking(t.app, hid, repeating, { amountCents: 400 });
    await seedBooking(t.app, hid, from, { amountCents: 400 });
    const payout = await seedBooking(t.app, hid, from, { type: 'out', amountCents: 400 });
    expect((await move(payout, { goalId: repeating })).body).toMatchObject({
      booking: { goalId: repeating, cycleNo: 1 },
      goals: [
        { id: repeating, cycleNo: 2, savedCents: 0 },
        { id: from, savedCents: 400 },
      ],
      events: [{ type: 'cycleRestarted', goalId: repeating, cycleNo: 2 }],
    });
  });

  it('gives one answer for a goal that is missing or of another household', async () => {
    const id = await seedBooking(t.app, hid, from);
    const other = await t.household();
    const foreign = await seedGoal(t.app, other, await seedAccount(t.app, other));
    for (const goalId of [randomUUID(), foreign, account, id]) {
      const response = await move(id, { goalId });
      expect(response.status).toBe(400);
      expect(fieldCodes(response)).toEqual({ goalId: 'GOAL_UNKNOWN' });
    }
    expect(fieldCodes(await move(id, { goalId: 'abc' }))).toEqual({ goalId: 'IS_UUID' });
    expect(fieldCodes(await move(id, { goalId: null }))).toEqual({ goalId: 'IS_UUID' });
    expect(await saved(from)).toBe(10_000);
  });

  it('changes nothing for the goal it is in', async () => {
    const id = await seedBooking(t.app, hid, from);
    const response = await move(id, { goalId: from });
    expect(response.body).toMatchObject({ booking: { editedAt: null }, goals: [{ id: from }] });
    expect((response.body as WriteBody).goals).toHaveLength(1);
  });
});
