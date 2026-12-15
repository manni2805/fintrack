import { randomUUID } from 'node:crypto';
import {
  type BookingCreateRequest,
  ErrorCode,
  MAX_SAVED_CENTS,
  type RepeatRule,
} from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import type { Person } from './account-support.js';
import { BookingsTestApp, type WriteBody } from './booking-support.js';
import { SAME_ORIGIN, seedAccount, seedBooking, seedGoal } from './support.js';

describe('DELETE /api/bookings/:id (S05)', () => {
  const t = new BookingsTestApp();
  let hid: string;
  let account: string;
  let goal: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    account = await seedAccount(t.app, hid);
    goal = await seedGoal(t.app, hid, account, { targetCents: 50_000 });
  });

  const remove = (person: Person, id: string) => t.send(person, 'delete', `/bookings/${id}`);
  const stored = async (id: string) => (await t.storedBookings(hid)).find((b) => b.id === id)!;
  const goalOf = async (goalId = goal) =>
    (await t.send('admin', 'get', `/goals/${goalId}`)).body as Record<string, unknown>;
  const expectConflict = async (id: string, code: ErrorCode) => {
    const response = await remove('editor', id);
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ code, params: {} });
    expect(await stored(id)).toMatchObject({ deletedAt: null });
  };

  it('deletes a booking, which is then gone everywhere', async () => {
    await seedBooking(t.app, hid, goal, { amountCents: 3_000 });
    const id = await seedBooking(t.app, hid, goal, { amountCents: 1_000 });
    const response = await remove('editor', id);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ goals: [await goalOf()], events: [] });
    expect(await goalOf()).toMatchObject({ savedCents: 3_000 });
    expect(await stored(id)).toMatchObject({ deletedAt: t.clock.now() });
    expect((await t.send('admin', 'get', `/bookings/${id}`)).status).toBe(404);
    expect((await remove('editor', id)).status).toBe(404);
    expect((await t.send('admin', 'get', `/households/${hid}/bookings`)).body).toMatchObject({
      total: 1,
    });
  });

  it('deletes a withdrawal, and gives the money back to the goal', async () => {
    await seedBooking(t.app, hid, goal, { amountCents: 3_000 });
    const id = await seedBooking(t.app, hid, goal, { type: 'out', amountCents: 1_000 });
    expect((await remove('editor', id)).body).toMatchObject({ goals: [{ savedCents: 3_000 }] });
  });

  it('refuses to delete a deposit that was withdrawn again', async () => {
    const id = await seedBooking(t.app, hid, goal, { amountCents: 1_000 });
    await seedBooking(t.app, hid, goal, { type: 'out', amountCents: 1 });
    await expectConflict(id, ErrorCode.DEPOSIT_ALREADY_WITHDRAWN);
  });

  it('refuses to delete a withdrawal when more than the largest amount would be saved', async () => {
    await seedBooking(t.app, hid, goal, { amountCents: MAX_SAVED_CENTS });
    const id = await seedBooking(t.app, hid, goal, { type: 'out', amountCents: 1 });
    await seedBooking(t.app, hid, goal, { amountCents: 1 });
    await expectConflict(id, ErrorCode.SAVED_TOO_HIGH);
  });

  it('does not complete a cycle by deleting a deposit', async () => {
    const repeating = await seedGoal(t.app, hid, account, { repeatRule: { type: 'monthly' } });
    await seedBooking(t.app, hid, repeating, { amountCents: 600 });
    await seedBooking(t.app, hid, repeating, { type: 'out', amountCents: 600 });
    const id = await seedBooking(t.app, hid, repeating, { amountCents: 400 });
    expect((await remove('editor', id)).body).toMatchObject({
      goals: [{ cycleNo: 1, savedCents: 0 }],
      events: [],
    });
  });

  describe('a booking of a completed cycle', () => {
    let repeating: string;
    let deposit: string;

    const book = (values: Partial<BookingCreateRequest>) =>
      t.send('editor', 'post', `/households/${hid}/bookings`).send({
        id: uuidv7(t.clock.now()),
        goalId: repeating,
        type: 'out',
        amountCents: 500,
        bookingDate: '2026-12-14',
        ...values,
      } satisfies BookingCreateRequest);
    const payOut = async (values: Partial<BookingCreateRequest> = {}) =>
      ((await book(values)).body as WriteBody).booking.id;
    const seedRepeating = async (repeatRule: RepeatRule, dueDate: string) => {
      repeating = await seedGoal(t.app, hid, account, { repeatRule, dueDate, dueAnchor: dueDate });
      deposit = await seedBooking(t.app, hid, repeating, { amountCents: 500 });
    };

    beforeEach(() => seedRepeating({ type: 'monthly' }, '2026-11-30'));

    it('stays', async () => {
      const payout = await payOut();
      await expectConflict(deposit, ErrorCode.CYCLE_COMPLETED);
      // The current cycle has a booking, so the cycle before stays completed.
      await book({ type: 'in', amountCents: 1 });
      await expectConflict(payout, ErrorCode.CYCLE_COMPLETED);
    });

    it('reopens its cycle when it is the payout and the next cycle has nothing', async () => {
      const earlier = await seedBooking(t.app, hid, repeating, { type: 'out', amountCents: 100 });
      const payout = await payOut({ amountCents: 400 });
      expect(await goalOf(repeating)).toMatchObject({ cycleNo: 2, dueDate: '2026-12-30' });
      // A deleted booking of the new cycle does not count.
      const gone = ((await book({ type: 'in', amountCents: 5 })).body as WriteBody).booking.id;
      await remove('editor', gone);
      const response = await remove('editor', payout);
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        goals: [await goalOf(repeating)],
        events: [{ type: 'cycleReopened', goalId: repeating, cycleNo: 1 }],
      });
      expect(await goalOf(repeating)).toMatchObject({
        cycleNo: 1,
        savedCents: 400,
        dueDate: '2026-11-30',
      });
      expect(await t.storedCycles(hid)).toEqual([]);
      // The cycle is open again: its other withdrawal can be deleted.
      expect((await remove('editor', earlier)).status).toBe(200);
    });

    it.each<[string, object, string | null]>([
      ['due date', { dueDate: '2027-03-01' }, '2027-03-01'],
      ['rhythm', { repeatRule: { type: 'weekly' } }, '2026-12-30'],
    ])('keeps the %s that the user chose since', async (_, change, dueDate) => {
      const payout = await payOut();
      expect((await t.send('editor', 'patch', `/goals/${repeating}`).send(change)).status).toBe(
        200,
      );
      await remove('editor', payout);
      expect(await goalOf(repeating)).toMatchObject({ cycleNo: 1, dueDate });
      const [stored] = await t
        .storedGoals(hid)
        .then((goals) => goals.filter((g) => g.id === repeating));
      expect(stored).toMatchObject({ dueChosenCycleNo: 1 });
    });

    it('goes back to the due date when the user sent the same one again', async () => {
      const payout = await payOut();
      await t
        .send('editor', 'patch', `/goals/${repeating}`)
        .send({ dueDate: '2026-12-30', repeatRule: { type: 'monthly' } });
      await remove('editor', payout);
      expect(await goalOf(repeating)).toMatchObject({ cycleNo: 1, dueDate: '2026-11-30' });
    });

    it('reopens only the cycle just before the current one', async () => {
      const first = await payOut();
      await book({ type: 'in', amountCents: 300 });
      const second = await payOut({ amountCents: 300 });
      expect(await goalOf(repeating)).toMatchObject({ cycleNo: 3 });
      await expectConflict(first, ErrorCode.CYCLE_COMPLETED);
      expect((await remove('editor', second)).body).toMatchObject({
        events: [{ type: 'cycleReopened', cycleNo: 2 }],
      });
      await expectConflict(first, ErrorCode.CYCLE_COMPLETED);
    });

    it('reopens a cycle of a goal that no longer repeats', async () => {
      const payout = await payOut();
      await t.send('editor', 'patch', `/goals/${repeating}`).send({ repeatRule: { type: 'none' } });
      expect((await remove('editor', payout)).body).toMatchObject({
        goals: [{ cycleNo: 1, savedCents: 500, repeatRule: { type: 'none' } }],
      });
    });
  });

  it('answers the same 404 for a foreign and a missing booking', async () => {
    const other = await t.household();
    const foreign = await seedBooking(
      t.app,
      other,
      await seedGoal(t.app, other, await seedAccount(t.app, other)),
    );
    for (const [person, id] of [
      ['stranger', foreign],
      ['editor', randomUUID()],
    ] as const) {
      expect((await remove(person, id)).status).toBe(404);
    }
    expect((await t.storedBookings(other))[0]).toMatchObject({ deletedAt: null });
  });

  it.each<[Person, boolean, number]>([
    ['admin', true, 200],
    ['admin', false, 200],
    ['editor', true, 200],
    ['editor', false, 404],
    ['viewer', true, 403],
    ['viewer', false, 404],
    ['stranger', true, 404],
  ])('answers %s with shared goals %s: %i', async (person, goals, status) => {
    const household = await t.household({ goals });
    const goalId = await seedGoal(t.app, household, await seedAccount(t.app, household));
    const id = await seedBooking(t.app, household, goalId);
    expect((await remove(person, id)).status).toBe(status);
    const [booking] = await t.storedBookings(household);
    expect(booking!.deletedAt === null).toBe(status !== 200);
  });

  it('needs a session and the CSRF token', async () => {
    const id = await seedBooking(t.app, hid, goal);
    expect((await request(t.server).delete(`/api/bookings/${id}`).set(SAME_ORIGIN)).status).toBe(
      401,
    );
    expect((await remove('admin', id).set('X-CSRF-Token', 'forged')).status).toBe(403);
    expect(await stored(id)).toMatchObject({ deletedAt: null });
  });
});
