import { randomUUID } from 'node:crypto';
import { ErrorCode, MAX_SAVED_CENTS } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import type { Person } from './account-support.js';
import { BookingsTestApp, type WriteBody } from './booking-support.js';
import { fieldCodes } from './goal-support.js';
import { SAME_ORIGIN, captureLogs, seedAccount, seedBooking, seedGoal } from './support.js';
import { inTimeZone } from './time-zone.js';

describe('PATCH /api/bookings/:id (B05)', () => {
  inTimeZone('Pacific/Apia');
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

  const update = (person: Person, id: string, values: object) =>
    t.send(person, 'patch', `/bookings/${id}`).send(values);
  const stored = async (id: string) => (await t.storedBookings(hid)).find((b) => b.id === id)!;
  const saved = async (goalId = goal) =>
    ((await t.send('admin', 'get', `/goals/${goalId}`)).body as { savedCents: number }).savedCents;
  const later = () => t.clock.advance(60_000);

  it('changes only the fields sent, and answers the booking with its goal', async () => {
    const id = await seedBooking(t.app, hid, goal, {
      amountCents: 1_000,
      note: 'Alt',
      createdBy: t.users.admin.id,
    });
    later();
    const response = await update('editor', id, { amountCents: 1_500 });
    expect(response.status).toBe(200);
    const { booking, goals, events } = response.body as WriteBody;
    expect(booking).toMatchObject({
      id,
      amountCents: 1_500,
      note: 'Alt',
      type: 'in',
      bookingDate: '2026-12-14',
      editedAt: t.clock.now().toISOString(),
    });
    expect(goals).toEqual([(await t.send('admin', 'get', `/goals/${goal}`)).body]);
    expect(goals[0]).toMatchObject({ savedCents: 1_500 });
    expect(events).toEqual([]);
    // Who made it stays.
    expect(await stored(id)).toMatchObject({
      amountCents: 1_500,
      createdBy: t.users.admin.id,
      editedAt: t.clock.now(),
    });
  });

  it('changes the date and the note, and removes a note with null or blanks', async () => {
    const id = await seedBooking(t.app, hid, goal, { note: 'Alt' });
    const response = await update('editor', id, { bookingDate: '2026-12-15', note: ' Neu\r\n2 ' });
    expect((response.body as WriteBody).booking).toMatchObject({
      bookingDate: '2026-12-15',
      note: 'Neu\n2',
    });
    for (const note of [null, '  ']) {
      await update('editor', id, { note: 'x' });
      expect((await update('editor', id, { note })).body).toMatchObject({
        booking: { note: null },
      });
    }
  });

  it('changes nothing, not even the time of the edit, for the stored values or none', async () => {
    const id = await seedBooking(t.app, hid, goal, { note: 'Gleich', amountCents: 700 });
    for (const values of [{}, { note: ' Gleich ', amountCents: 700, type: 'in' }]) {
      const response = await update('editor', id, values);
      expect(response.status).toBe(200);
      expect((response.body as WriteBody).booking.editedAt).toBeNull();
    }
    expect(await stored(id)).toMatchObject({ editedAt: null });
  });

  it('turns a deposit into a withdrawal and back', async () => {
    await seedBooking(t.app, hid, goal, { amountCents: 5_000 });
    const id = await seedBooking(t.app, hid, goal, { amountCents: 1_000 });
    await update('editor', id, { type: 'out' });
    expect(await saved()).toBe(4_000);
    await update('editor', id, { type: 'in', amountCents: 2_000 });
    expect(await saved()).toBe(7_000);
  });

  it('refuses to lower a deposit below what was withdrawn of it', async () => {
    const id = await seedBooking(t.app, hid, goal, { amountCents: 1_000 });
    await seedBooking(t.app, hid, goal, { type: 'out', amountCents: 700 });
    for (const values of [{ amountCents: 699 }, { type: 'out' }]) {
      const response = await update('editor', id, values);
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        errors: { amountCents: { code: 'DEPOSIT_ALREADY_WITHDRAWN', params: { minCents: 700 } } },
      });
    }
    expect((await update('editor', id, { amountCents: 700 })).status).toBe(200);
    expect(await saved()).toBe(0);
  });

  it('refuses to raise a withdrawal above what is saved', async () => {
    await seedBooking(t.app, hid, goal, { amountCents: 1_000 });
    const id = await seedBooking(t.app, hid, goal, { type: 'out', amountCents: 400 });
    const response = await update('editor', id, { amountCents: 1_001 });
    expect(response.body).toMatchObject({
      errors: { amountCents: { code: 'WITHDRAWAL_EXCEEDS_SAVED', params: { maxCents: 1_000 } } },
    });
    expect((await update('editor', id, { amountCents: 1_000 })).status).toBe(200);
  });

  it('refuses more than the largest amount', async () => {
    await seedBooking(t.app, hid, goal, { amountCents: MAX_SAVED_CENTS });
    const id = await seedBooking(t.app, hid, goal, { type: 'out', amountCents: 10 });
    const response = await update('editor', id, { type: 'in' });
    expect(fieldCodes(response)).toEqual({ amountCents: 'SAVED_TOO_HIGH' });
  });

  it('reports that an edit reaches the goal', async () => {
    const id = await seedBooking(t.app, hid, goal, { amountCents: 40_000 });
    expect((await update('editor', id, { amountCents: 50_000 })).body).toMatchObject({
      events: [{ type: 'goalReached', goalId: goal, cycleNo: 1 }],
    });
    expect((await update('editor', id, { amountCents: 60_000 })).body).toMatchObject({
      events: [],
    });
  });

  it('completes the cycle of a repeating goal when an edit takes the last of the money', async () => {
    const repeating = await seedGoal(t.app, hid, account, {
      repeatRule: { type: 'monthly' },
      dueDate: '2026-12-31',
      dueAnchor: '2026-12-31',
    });
    await seedBooking(t.app, hid, repeating, { amountCents: 1_000 });
    const id = await seedBooking(t.app, hid, repeating, { type: 'out', amountCents: 400 });
    const response = await update('editor', id, { amountCents: 1_000 });
    expect(response.body).toMatchObject({
      booking: { cycleNo: 1 },
      goals: [{ cycleNo: 2, savedCents: 0, dueDate: '2027-01-31' }],
      events: [{ type: 'cycleRestarted', goalId: repeating, cycleNo: 2 }],
    });
    expect(await t.storedCycles(hid)).toMatchObject([
      { cycleNo: 1, paidOutCents: 1_000, payoutBookingId: id },
    ]);
  });

  describe('a booking of a completed cycle', () => {
    let repeating: string;
    let deposit: string;
    let payout: string;

    beforeEach(async () => {
      repeating = await seedGoal(t.app, hid, account, { repeatRule: { type: 'yearly' } });
      deposit = await seedBooking(t.app, hid, repeating, {
        amountCents: 800,
        bookingDate: '2026-01-05',
      });
      const response = await t.send('editor', 'post', `/households/${hid}/bookings`).send({
        id: uuidv7(t.clock.now()),
        goalId: repeating,
        type: 'out',
        amountCents: 800,
        bookingDate: '2026-12-01',
      });
      payout = (response.body as WriteBody).booking.id;
    });

    it('keeps its amount, type and goal', async () => {
      const other = await seedGoal(t.app, hid, account);
      for (const [id, values] of [
        [deposit, { amountCents: 801 }],
        [deposit, { type: 'out' }],
        [payout, { amountCents: 1 }],
        [payout, { type: 'in' }],
        [payout, { goalId: other }],
      ] as const) {
        const response = await update('editor', id, values);
        expect(response.status).toBe(409);
        expect(response.body).toMatchObject({ code: ErrorCode.CYCLE_COMPLETED });
      }
      expect(await saved(repeating)).toBe(0);
    });

    it('changes its note and date; the date of the payout is the end of the cycle', async () => {
      const response = await update('editor', deposit, { note: 'Januar', amountCents: 800 });
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        booking: { cycleNo: 1, note: 'Januar', editedAt: t.clock.now().toISOString() },
        goals: [{ id: repeating, cycleNo: 2 }],
        events: [],
      });
      expect((await update('editor', payout, { bookingDate: '2026-12-03' })).status).toBe(200);
      expect(await t.storedCycles(hid)).toMatchObject([{ cycleNo: 1, endedOn: '2026-12-03' }]);
    });
  });

  it.each<[string, object, Record<string, string>]>([
    ['an amount of 0', { amountCents: 0 }, { amountCents: 'MIN' }],
    ['no amount', { amountCents: null }, { amountCents: 'IS_INT' }],
    ['an unknown type', { type: 'transfer' }, { type: 'IS_IN' }],
    ['no date', { bookingDate: null }, { bookingDate: 'IS_DATE_STRING' }],
    ['a date after tomorrow', { bookingDate: '2026-12-16' }, { bookingDate: 'DATE_IN_FUTURE' }],
    ['a note with a tab', { note: 'a\tb' }, { note: 'MATCHES' }],
    ['the id', { id: uuidv7(new Date()) }, { id: 'UNKNOWN_FIELD' }],
    ['the cycle', { cycleNo: 2 }, { cycleNo: 'UNKNOWN_FIELD' }],
  ])('refuses %s', async (_, values, errors) => {
    const id = await seedBooking(t.app, hid, goal);
    const response = await update('editor', id, values);
    expect(response.status).toBe(400);
    expect(fieldCodes(response)).toEqual(errors);
    expect(await stored(id)).toMatchObject({ editedAt: null, amountCents: 10_000 });
  });

  it('answers the same 404 for a deleted, foreign and missing booking', async () => {
    const deleted = await seedBooking(t.app, hid, goal, { deletedAt: t.clock.now() });
    const other = await t.household();
    const foreign = await seedBooking(
      t.app,
      other,
      await seedGoal(t.app, other, await seedAccount(t.app, other)),
    );
    for (const [person, id] of [
      ['editor', deleted],
      ['stranger', foreign],
      ['editor', randomUUID()],
    ] as const) {
      const response = await update(person, id, { amountCents: 1 });
      expect(response.status).toBe(404);
    }
    expect((await t.storedBookings(other))[0]).toMatchObject({ amountCents: 10_000 });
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
    expect((await update(person, id, { amountCents: 5 })).status).toBe(status);
    const [booking] = await t.storedBookings(household);
    expect(booking!.amountCents).toBe(status === 200 ? 5 : 10_000);
  });

  it('needs a session and the CSRF token', async () => {
    const id = await seedBooking(t.app, hid, goal);
    const path = `/api/bookings/${id}`;
    expect(
      (await request(t.server).patch(path).set(SAME_ORIGIN).send({ amountCents: 1 })).status,
    ).toBe(401);
    const forged = await update('admin', id, { amountCents: 1 }).set('X-CSRF-Token', 'forged');
    expect(forged.status).toBe(403);
    expect(await stored(id)).toMatchObject({ amountCents: 10_000 });
  });

  it('logs neither notes nor amounts', async () => {
    const id = await seedBooking(t.app, hid, goal);
    const logs = await captureLogs(async () => {
      await update('editor', id, { amountCents: 7_654_321, note: 'Geheimnotiz' });
    });
    expect(logs).toContain('/api/bookings/:id');
    expect(logs).not.toMatch(/geheimnotiz|7654321/i);
  });
});
