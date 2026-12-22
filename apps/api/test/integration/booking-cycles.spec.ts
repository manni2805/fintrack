import { randomUUID } from 'node:crypto';
import { type BookingCreateRequest, type RepeatRule } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import type { Person } from './account-support.js';
import { BookingsTestApp, type WriteBody } from './booking-support.js';
import { seedAccount, seedBooking, seedGoal } from './support.js';
import { inTimeZone } from './time-zone.js';

/** A payout empties a repeating goal: its cycle is completed and the next one starts (S03, S04). */
describe('completed cycles', () => {
  inTimeZone('Pacific/Apia');
  const t = new BookingsTestApp();
  let hid: string;
  let account: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    account = await seedAccount(t.app, hid);
  });

  const repeating = (repeatRule: RepeatRule, dueDate: string | null, dueAnchor = dueDate) =>
    seedGoal(t.app, hid, account, { repeatRule, dueDate, dueAnchor, targetCents: 100_000 });
  const book = (goalId: string, values: Partial<BookingCreateRequest> = {}) =>
    t.send('editor', 'post', `/households/${hid}/bookings`).send({
      id: uuidv7(t.clock.now()),
      goalId,
      type: 'out',
      amountCents: 500,
      bookingDate: '2026-12-14',
      ...values,
    } satisfies BookingCreateRequest);
  const goalOf = async (goalId: string) =>
    (await t.send('admin', 'get', `/goals/${goalId}`)).body as Record<string, unknown>;

  describe('a payout', () => {
    it('completes the cycle when it takes the last of the money, and starts the next one', async () => {
      const goal = await repeating({ type: 'monthly' }, '2026-12-31');
      await seedBooking(t.app, hid, goal, { amountCents: 700 });
      await seedBooking(t.app, hid, goal, { type: 'out', amountCents: 200 });
      const response = await book(goal);
      expect(response.status).toBe(201);
      const { booking, goals, events } = response.body as WriteBody;
      // The payout belongs to the cycle it completed.
      expect(booking.cycleNo).toBe(1);
      expect(events).toEqual([{ type: 'cycleRestarted', goalId: goal, cycleNo: 2 }]);
      expect(goals).toEqual([await goalOf(goal)]);
      expect(goals[0]).toMatchObject({ cycleNo: 2, savedCents: 0, dueDate: '2027-01-31' });
      expect(await t.storedCycles(hid)).toEqual([
        {
          householdId: hid,
          goalId: goal,
          cycleNo: 1,
          dueDate: '2026-12-31',
          paidOutCents: 700,
          endedOn: '2026-12-14',
          payoutBookingId: booking.id,
        },
      ]);
      // The next deposit goes into the new cycle and starts from 0.
      const next = await book(goal, { type: 'in', amountCents: 50 });
      expect((next.body as WriteBody).booking.cycleNo).toBe(2);
      expect((next.body as WriteBody).goals[0]).toMatchObject({ savedCents: 50 });
    });

    it('moves the due date after the payout when it comes late, counted from the anchor', async () => {
      // Due on the last day of the month since January; the payout comes in the middle of December.
      const goal = await repeating({ type: 'monthly' }, '2026-11-30', '2026-01-31');
      await seedBooking(t.app, hid, goal, { amountCents: 500 });
      const response = await book(goal, { bookingDate: '2026-12-14' });
      expect((response.body as WriteBody).goals[0]).toMatchObject({ dueDate: '2026-12-31' });
      const [goalRow] = await t.storedGoals(hid);
      expect(goalRow).toMatchObject({ dueAnchor: '2026-01-31', cycleNo: 2, dueChosenCycleNo: 1 });
    });

    it.each<[string, RepeatRule, string | null, string | null]>([
      ['every two weeks', { type: 'custom', every: 2, unit: 'week' }, '2026-12-10', '2026-12-24'],
      ['every year from a leap day', { type: 'yearly' }, '2024-02-29', '2027-02-28'],
      ['without a due date', { type: 'quarterly' }, null, null],
      ['past the last date', { type: 'yearly' }, '2199-12-31', null],
    ])('moves the due date %s', async (_, rule, dueDate, next) => {
      const goal = await repeating(rule, dueDate);
      await seedBooking(t.app, hid, goal, { amountCents: 500 });
      expect((await book(goal)).body).toMatchObject({
        goals: [{ cycleNo: 2, dueDate: next }],
      });
    });

    it('completes the cycle whether the target was reached or not', async () => {
      const goal = await repeating({ type: 'yearly' }, null);
      await seedBooking(t.app, hid, goal, { amountCents: 500 });
      const response = await book(goal);
      expect((response.body as WriteBody).events).toMatchObject([{ type: 'cycleRestarted' }]);
    });

    it('leaves the cycle open while money is left, and a goal that does not repeat', async () => {
      const goal = await repeating({ type: 'monthly' }, '2026-12-31');
      const once = await seedGoal(t.app, hid, account);
      for (const id of [goal, once]) await seedBooking(t.app, hid, id, { amountCents: 600 });
      expect(await book(goal)).toMatchObject({ body: { events: [] } });
      expect(await book(once, { amountCents: 600 })).toMatchObject({ body: { events: [] } });
      expect(await goalOf(once)).toMatchObject({ cycleNo: 1, savedCents: 0 });
      expect(await goalOf(goal)).toMatchObject({ cycleNo: 1, savedCents: 100 });
      expect(await t.storedCycles(hid)).toEqual([]);
    });
  });

  describe('GET /api/goals/:id/cycles', () => {
    const cycles = (person: Person, goalId: string) =>
      t.send(person, 'get', `/goals/${goalId}/cycles`);

    it('answers the completed cycles, newest first', async () => {
      const goal = await repeating({ type: 'monthly' }, '2026-10-31');
      expect((await cycles('viewer', goal)).body).toEqual([]);
      await seedBooking(t.app, hid, goal, { amountCents: 300, bookingDate: '2026-10-01' });
      await seedBooking(t.app, hid, goal, { amountCents: 900, deletedAt: t.clock.now() });
      const payout = async (values: Partial<BookingCreateRequest>) =>
        ((await book(goal, values)).body as WriteBody).booking.id;
      const first = await payout({ amountCents: 300, bookingDate: '2026-10-20' });
      await seedBooking(t.app, hid, goal, { amountCents: 800 });
      await book(goal, { amountCents: 100 });
      // Only the withdrawal that took the last of the money completed the cycle.
      const second = await payout({ amountCents: 700 });
      // The current cycle is not completed.
      await seedBooking(t.app, hid, goal, { amountCents: 50 });
      const response = await cycles('viewer', goal);
      expect(response.status).toBe(200);
      expect(response.body).toEqual([
        {
          cycleNo: 2,
          dueDate: '2026-11-30',
          paidOutCents: 800,
          endedOn: '2026-12-14',
          payoutBookingId: second,
          bookingCount: 3,
        },
        {
          cycleNo: 1,
          dueDate: '2026-10-31',
          paidOutCents: 300,
          endedOn: '2026-10-20',
          payoutBookingId: first,
          bookingCount: 2,
        },
      ]);
    });

    it.each<[Person, boolean, number]>([
      ['admin', true, 200],
      ['admin', false, 200],
      ['editor', true, 200],
      ['editor', false, 404],
      ['viewer', true, 200],
      ['viewer', false, 404],
      ['stranger', true, 404],
    ])('answers %s with shared goals %s: %i', async (person, goals, status) => {
      const household = await t.household({ goals });
      const goal = await seedGoal(t.app, household, await seedAccount(t.app, household));
      expect((await cycles(person, goal)).status).toBe(status);
    });

    it('answers 404 for a goal that does not exist', async () => {
      expect((await cycles('admin', randomUUID())).status).toBe(404);
    });

    it('needs a session', async () => {
      const goal = await repeating({ type: 'monthly' }, null);
      expect((await request(t.server).get(`/api/goals/${goal}/cycles`)).status).toBe(401);
    });
  });
});
