import { randomUUID } from 'node:crypto';
import { type BookingCreateRequest, ErrorCode, MAX_SAVED_CENTS } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DeletedCleanup } from '../../src/bookings/deleted-cleanup.js';
import { uuidv7 } from '../../src/common/uuid.js';
import type { Person } from './account-support.js';
import { BookingsTestApp, type WriteBody } from './booking-support.js';
import { SAME_ORIGIN, seedAccount, seedBooking, seedGoal } from './support.js';

const MINUTE = 60_000;

describe('POST /api/bookings/:id/restore (S05)', () => {
  const t = new BookingsTestApp();
  let hid: string;
  let account: string;
  let goal: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    account = await seedAccount(t.app, hid);
    goal = await seedGoal(t.app, hid, account, { targetCents: 1_000 });
  });

  const restore = (person: Person, id: string) => t.send(person, 'post', `/bookings/${id}/restore`);
  const remove = (id: string) => t.send('editor', 'delete', `/bookings/${id}`);
  const book = (goalId: string, values: Partial<BookingCreateRequest>) =>
    t.send('editor', 'post', `/households/${hid}/bookings`).send({
      id: uuidv7(t.clock.now()),
      goalId,
      type: 'out',
      amountCents: 500,
      bookingDate: '2026-12-14',
      ...values,
    } satisfies BookingCreateRequest);
  const stored = async (id: string) => (await t.storedBookings(hid)).find((b) => b.id === id);
  const goalOf = async (goalId = goal) =>
    (await t.send('admin', 'get', `/goals/${goalId}`)).body as Record<string, unknown>;
  const expectConflict = async (id: string, code: ErrorCode, params = {}) => {
    const response = await restore('editor', id);
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ code, params });
    expect((await stored(id))!.deletedAt).not.toBeNull();
  };

  it('brings a deleted booking back, for everybody who may edit the goals', async () => {
    const id = await seedBooking(t.app, hid, goal, { amountCents: 1_000, note: 'Zurück' });
    await remove(id);
    t.clock.advance(10 * MINUTE);
    const response = await restore('admin', id);
    expect(response.status).toBe(200);
    const { booking, goals, events } = response.body as WriteBody;
    expect(booking).toEqual((await t.send('admin', 'get', `/bookings/${id}`)).body);
    expect(booking).toMatchObject({ id, amountCents: 1_000, note: 'Zurück', editedAt: null });
    expect(goals).toEqual([await goalOf()]);
    expect(goals[0]).toMatchObject({ savedCents: 1_000 });
    // Getting back to the target is no news.
    expect(events).toEqual([]);
    expect(await stored(id)).toMatchObject({ deletedAt: null });
  });

  it('answers a booking that is not deleted as it is', async () => {
    const id = await seedBooking(t.app, hid, goal);
    const response = await restore('editor', id);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ booking: { id }, goals: [{ id: goal }], events: [] });
  });

  it('ends 10 minutes after the delete', async () => {
    const id = await seedBooking(t.app, hid, goal);
    await remove(id);
    t.clock.advance(10 * MINUTE + 1);
    await expectConflict(id, ErrorCode.RESTORE_WINDOW_ENDED, { minutes: 10 });
  });

  it('is not possible once its cycle is completed', async () => {
    const repeating = await seedGoal(t.app, hid, account, { repeatRule: { type: 'monthly' } });
    await seedBooking(t.app, hid, repeating, { amountCents: 300 });
    const id = await seedBooking(t.app, hid, repeating, { amountCents: 200 });
    await remove(id);
    await book(repeating, { amountCents: 300 });
    await expectConflict(id, ErrorCode.RESTORE_NOT_POSSIBLE);
  });

  it('is not possible when the saved amount would leave its range', async () => {
    await seedBooking(t.app, hid, goal, { amountCents: 1_000 });
    const withdrawal = await seedBooking(t.app, hid, goal, { type: 'out', amountCents: 400 });
    await remove(withdrawal);
    await book(goal, { amountCents: 800 });
    await expectConflict(withdrawal, ErrorCode.RESTORE_NOT_POSSIBLE);
    const full = await seedGoal(t.app, hid, account);
    await seedBooking(t.app, hid, full, { amountCents: MAX_SAVED_CENTS - 1 });
    const deposit = await seedBooking(t.app, hid, full, { amountCents: 2 });
    await remove(deposit);
    await book(full, { type: 'in', amountCents: 1 });
    await expectConflict(deposit, ErrorCode.RESTORE_NOT_POSSIBLE);
  });

  it('completes the cycle again that deleting the payout reopened', async () => {
    const repeating = await seedGoal(t.app, hid, account, {
      repeatRule: { type: 'monthly' },
      dueDate: '2026-12-31',
      dueAnchor: '2026-12-31',
    });
    await seedBooking(t.app, hid, repeating, { amountCents: 500 });
    const payout = ((await book(repeating, {})).body as WriteBody).booking.id;
    const before = await t.storedCycles(hid);
    expect((await remove(payout)).body).toMatchObject({ events: [{ type: 'cycleReopened' }] });
    const response = await restore('editor', payout);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      booking: { id: payout, cycleNo: 1 },
      goals: [{ cycleNo: 2, savedCents: 0, dueDate: '2027-01-31' }],
      events: [{ type: 'cycleRestarted', goalId: repeating, cycleNo: 2 }],
    });
    expect(await t.storedCycles(hid)).toEqual(before);
  });

  it('answers the same 404 for a purged, foreign and missing booking', async () => {
    const purged = await seedBooking(t.app, hid, goal);
    await remove(purged);
    t.clock.advance(24 * 60 * MINUTE + 1);
    await t.app.get(DeletedCleanup).run();
    const other = await t.household();
    const foreign = await seedBooking(
      t.app,
      other,
      await seedGoal(t.app, other, await seedAccount(t.app, other)),
      {
        deletedAt: t.clock.now(),
      },
    );
    for (const [person, id] of [
      ['editor', purged],
      ['stranger', foreign],
      ['editor', randomUUID()],
    ] as const) {
      expect((await restore(person, id)).status).toBe(404);
    }
    expect((await t.storedBookings(other))[0]!.deletedAt).not.toBeNull();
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
    const id = await seedBooking(t.app, household, goalId, { deletedAt: t.clock.now() });
    expect((await restore(person, id)).status).toBe(status);
    const [booking] = await t.storedBookings(household);
    expect(booking!.deletedAt === null).toBe(status === 200);
  });

  it('needs a session and the CSRF token', async () => {
    const id = await seedBooking(t.app, hid, goal, { deletedAt: t.clock.now() });
    const path = `/api/bookings/${id}/restore`;
    expect((await request(t.server).post(path).set(SAME_ORIGIN)).status).toBe(401);
    expect((await restore('admin', id).set('X-CSRF-Token', 'forged')).status).toBe(403);
    expect((await stored(id))!.deletedAt).not.toBeNull();
  });
});

describe('purging deleted bookings (cleanup.deleted)', () => {
  const t = new BookingsTestApp();

  beforeAll(() => t.start());
  afterAll(() => t.stop());

  it('removes bookings deleted more than 24 hours ago', async () => {
    const hid = await t.household();
    const goal = await seedGoal(t.app, hid, await seedAccount(t.app, hid));
    const now = t.clock.now().getTime();
    const old = await seedBooking(t.app, hid, goal, {
      deletedAt: new Date(now - 24 * 60 * MINUTE - 1),
    });
    const recent = await seedBooking(t.app, hid, goal, {
      deletedAt: new Date(now - 24 * 60 * MINUTE),
    });
    const live = await seedBooking(t.app, hid, goal);
    await t.app.get(DeletedCleanup).run();
    expect((await t.storedBookings(hid)).map(({ id }) => id).sort()).toEqual([recent, live].sort());
    expect(old).toBeDefined();
  });
});
