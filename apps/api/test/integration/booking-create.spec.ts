import { randomUUID } from 'node:crypto';
import {
  type BookingCreateRequest,
  ErrorCode,
  MAX_BOOKING_CENTS,
  MAX_SAVED_CENTS,
} from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import type { Person } from './account-support.js';
import { BookingsTestApp, type WriteBody } from './booking-support.js';
import { fieldCodes } from './goal-support.js';
import { SAME_ORIGIN, captureLogs, seedAccount, seedBooking, seedGoal } from './support.js';
import { inTimeZone } from './time-zone.js';

describe('POST /api/households/:hid/bookings (B03, B04)', () => {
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

  const body = (values: Partial<BookingCreateRequest> = {}): BookingCreateRequest => ({
    id: uuidv7(t.clock.now()),
    goalId: goal,
    type: 'in',
    amountCents: 10_000,
    bookingDate: '2026-12-14',
    ...values,
  });
  const create = (person: Person, values: object, householdId = hid) =>
    t.send(person, 'post', `/households/${householdId}/bookings`).send(values);
  const saved = async (goalId = goal) =>
    ((await t.send('admin', 'get', `/goals/${goalId}`)).body as { savedCents: number }).savedCents;

  it('creates a deposit and answers it with the goal and its events', async () => {
    const sent = body({ note: '  Weihnachtsgeld \r\nvon Oma  ' });
    const response = await create('editor', sent);
    expect(response.status).toBe(201);
    const now = t.clock.now().toISOString();
    const booking = {
      id: sent.id,
      householdId: hid,
      goalId: goal,
      cycleNo: 1,
      type: 'in',
      amountCents: 10_000,
      bookingDate: '2026-12-14',
      note: 'Weihnachtsgeld \nvon Oma',
      createdByName: 'Max Mustermann',
      createdAt: now,
      editedAt: null,
      source: 'manual',
      rateId: null,
    };
    const goalBody = (await t.send('admin', 'get', `/goals/${goal}`)).body as object;
    expect(response.body).toEqual({ booking, goals: [goalBody], events: [] });
    expect(goalBody).toMatchObject({ cycleNo: 1, savedCents: 10_000 });
    const { createdByName, source, rateId, ...stored } = booking;
    expect(createdByName).toBe('Max Mustermann');
    expect(await t.storedBookings(hid)).toEqual([
      {
        ...stored,
        createdBy: t.users.editor.id,
        createdAt: t.clock.now(),
        deletedAt: null,
        source,
        rateId,
      },
    ]);
  });

  it('withdraws up to what is saved, and tells how much that is', async () => {
    await seedBooking(t.app, hid, goal, { amountCents: 3_000 });
    await seedBooking(t.app, hid, goal, { type: 'out', amountCents: 1_000 });
    const tooMuch = await create('editor', body({ type: 'out', amountCents: 2_001 }));
    expect(tooMuch.status).toBe(400);
    expect(tooMuch.body).toMatchObject({
      code: ErrorCode.VALIDATION_FAILED,
      errors: { amountCents: { code: 'WITHDRAWAL_EXCEEDS_SAVED', params: { maxCents: 2_000 } } },
    });
    const all = await create('editor', body({ type: 'out', amountCents: 2_000 }));
    expect(all.status).toBe(201);
    expect((all.body as WriteBody).goals[0]).toMatchObject({ savedCents: 0 });
    // A goal that does not repeat stays in its cycle.
    expect((all.body as WriteBody).events).toEqual([]);
    expect(await saved()).toBe(0);
  });

  it('counts the total, not the order of the booking dates', async () => {
    await seedBooking(t.app, hid, goal, { amountCents: 500, bookingDate: '2026-12-10' });
    const earlier = await create(
      'editor',
      body({ type: 'out', amountCents: 500, bookingDate: '2026-01-01' }),
    );
    expect(earlier.status).toBe(201);
  });

  it('counts only the current cycle and bookings that are not deleted', async () => {
    const repeating = await seedGoal(t.app, hid, account, { cycleNo: 2 });
    await seedBooking(t.app, hid, repeating, { cycleNo: 1, amountCents: 9_000 });
    await seedBooking(t.app, hid, repeating, { amountCents: 900, deletedAt: t.clock.now() });
    await seedBooking(t.app, hid, repeating, { amountCents: 100 });
    const response = await create(
      'editor',
      body({ goalId: repeating, type: 'out', amountCents: 101 }),
    );
    expect(response.body).toMatchObject({
      errors: { amountCents: { code: 'WITHDRAWAL_EXCEEDS_SAVED', params: { maxCents: 100 } } },
    });
    const deposit = await create('editor', body({ goalId: repeating }));
    expect((deposit.body as WriteBody).booking.cycleNo).toBe(2);
  });

  it('saves up to the largest amount', async () => {
    await seedBooking(t.app, hid, goal, { amountCents: MAX_BOOKING_CENTS - 1 });
    const tooHigh = await create('editor', body({ amountCents: 2 }));
    expect(tooHigh.status).toBe(400);
    expect(fieldCodes(tooHigh)).toEqual({ amountCents: 'SAVED_TOO_HIGH' });
    expect((await create('editor', body({ amountCents: 1 }))).status).toBe(201);
    expect(await saved()).toBe(MAX_SAVED_CENTS);
  });

  it('reports that the goal is reached when a deposit gets there, once', async () => {
    await seedBooking(t.app, hid, goal, { amountCents: 40_000 });
    const below = await create('editor', body({ amountCents: 9_999 }));
    expect((below.body as WriteBody).events).toEqual([]);
    const reached = await create('editor', body({ amountCents: 1 }));
    expect((reached.body as WriteBody).events).toEqual([
      { type: 'goalReached', goalId: goal, cycleNo: 1 },
    ]);
    const beyond = await create('editor', body({ amountCents: 1 }));
    expect((beyond.body as WriteBody).events).toEqual([]);
  });

  it('answers a repeated request with the booking and creates nothing', async () => {
    const sent = body({ note: 'Bonus' });
    expect((await create('editor', sent)).status).toBe(201);
    await seedBooking(t.app, hid, goal, { amountCents: 40_000 });
    const again = await create('editor', { ...sent, id: sent.id.toUpperCase(), note: ' Bonus ' });
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({
      booking: { id: sent.id, amountCents: 10_000, note: 'Bonus' },
      goals: [{ id: goal, savedCents: 50_000 }],
      events: [],
    });
    expect(await t.storedBookings(hid)).toHaveLength(2);
  });

  it.each<[string, Partial<BookingCreateRequest>]>([
    ['another amount', { amountCents: 10_001 }],
    ['another type', { type: 'out', amountCents: 1 }],
    ['another date', { bookingDate: '2026-12-13' }],
    ['another note', { note: 'Anders' }],
  ])('refuses the id of a booking with %s', async (_, values) => {
    const sent = body();
    await create('editor', sent);
    const response = await create('editor', { ...sent, ...values });
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ code: ErrorCode.ID_CONFLICT });
  });

  it('refuses the id of a booking of somebody else, a deleted one and one of another household', async () => {
    const sent = body();
    await create('editor', sent);
    const deleted = await seedBooking(t.app, hid, goal, { deletedAt: t.clock.now() });
    const other = await t.household();
    const foreign = await seedBooking(
      t.app,
      other,
      await seedGoal(t.app, other, await seedAccount(t.app, other)),
    );
    for (const [person, id] of [
      ['admin', sent.id],
      ['editor', deleted],
      ['editor', foreign],
    ] as const) {
      const response = await create(person, { ...sent, id });
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: ErrorCode.ID_CONFLICT });
    }
    expect(await t.storedBookings(hid)).toHaveLength(2);
  });

  it('takes the booking date of tomorrow in UTC, which is today somewhere', async () => {
    expect((await create('editor', body({ bookingDate: '2026-12-15' }))).status).toBe(201);
    const later = await create('editor', body({ bookingDate: '2026-12-16' }));
    expect(later.status).toBe(400);
    expect(fieldCodes(later)).toEqual({ bookingDate: 'DATE_IN_FUTURE' });
    expect((await create('editor', body({ bookingDate: '2000-01-01' }))).status).toBe(201);
  });

  it('takes a note of 140 characters over several lines', async () => {
    const note = `${'🐷'.repeat(69)}\n${'x'.repeat(70)}`;
    const response = await create('editor', body({ note }));
    expect(response.status).toBe(201);
    expect((response.body as WriteBody).booking.note).toBe(note);
    for (const blank of ['', '  \n ', null]) {
      const empty = await create('editor', body({ note: blank }));
      expect((empty.body as WriteBody).booking.note).toBeNull();
    }
  });

  it.each<[string, object, Record<string, string>]>([
    ['no amount', { amountCents: undefined }, { amountCents: 'IS_INT' }],
    ['an amount of 0', { amountCents: 0 }, { amountCents: 'MIN' }],
    ['a negative amount', { amountCents: -5 }, { amountCents: 'MIN' }],
    ['an amount in euros', { amountCents: 10.5 }, { amountCents: 'IS_INT' }],
    ['an amount as text', { amountCents: '100' }, { amountCents: 'IS_INT' }],
    ['too large an amount', { amountCents: MAX_BOOKING_CENTS + 1 }, { amountCents: 'MAX' }],
    ['an unknown type', { type: 'transfer' }, { type: 'IS_IN' }],
    ['no type', { type: undefined }, { type: 'IS_IN' }],
    ['no date', { bookingDate: undefined }, { bookingDate: 'IS_DATE_STRING' }],
    [
      'a date with a time',
      { bookingDate: '2026-12-14T10:00:00Z' },
      { bookingDate: 'IS_DATE_STRING' },
    ],
    [
      'a date that does not exist',
      { bookingDate: '2026-02-29' },
      { bookingDate: 'IS_DATE_STRING' },
    ],
    ['a date before 2000', { bookingDate: '1999-12-31' }, { bookingDate: 'IS_DATE_STRING' }],
    ['a note of 141 characters', { note: 'x'.repeat(141) }, { note: 'MAX_LENGTH' }],
    ['a note with a tab', { note: 'a\tb' }, { note: 'MATCHES' }],
    ['a note with NUL', { note: 'a\u0000b' }, { note: 'MATCHES' }],
    ['a note that is no text', { note: 5 }, { note: 'IS_STRING' }],
    ['no goal', { goalId: undefined }, { goalId: 'IS_UUID' }],
    ['a goal that is no UUID', { goalId: 'abc' }, { goalId: 'IS_UUID' }],
    ['an id that is no UUID v7', { id: randomUUID() }, { id: 'IS_UUID' }],
    ['a source', { source: 'rate' }, { source: 'UNKNOWN_FIELD' }],
    ['a cycle', { cycleNo: 1 }, { cycleNo: 'UNKNOWN_FIELD' }],
  ])('refuses %s', async (_, values, errors) => {
    const response = await create('editor', { ...body(), ...values });
    expect(response.status).toBe(400);
    expect(fieldCodes(response)).toEqual(errors);
    expect(await t.storedBookings(hid)).toEqual([]);
  });

  it('refuses an id from long ago', async () => {
    const response = await create('editor', body({ id: uuidv7(new Date('2026-12-12T08:59:00Z')) }));
    expect(fieldCodes(response)).toEqual({ id: 'CLIENT_ID_OUT_OF_WINDOW' });
  });

  it('gives one answer for a goal that is missing or of another household', async () => {
    const other = await t.household();
    const foreign = await seedGoal(t.app, other, await seedAccount(t.app, other));
    for (const goalId of [randomUUID(), foreign, account]) {
      const response = await create('editor', body({ goalId }));
      expect(response.status).toBe(400);
      expect(fieldCodes(response)).toEqual({ goalId: 'GOAL_UNKNOWN' });
    }
    expect(await t.storedBookings(hid)).toEqual([]);
    expect(await t.storedBookings(other)).toEqual([]);
  });

  it('works without access to the accounts', async () => {
    const household = await t.household({ balances: false });
    const goalId = await seedGoal(t.app, household, await seedAccount(t.app, household));
    const response = await create('editor', body({ goalId }), household);
    expect(response.status).toBe(201);
    expect((response.body as WriteBody).goals[0]).toMatchObject({ accountId: null });
  });

  it.each<[Person, boolean, number]>([
    ['admin', true, 201],
    ['admin', false, 201],
    ['editor', true, 201],
    ['editor', false, 404],
    ['viewer', true, 403],
    ['viewer', false, 404],
    ['stranger', true, 404],
  ])('answers %s with shared goals %s: %i', async (person, goals, status) => {
    const household = await t.household({ goals });
    const goalId = await seedGoal(t.app, household, await seedAccount(t.app, household));
    const response = await create(person, body({ goalId }), household);
    expect(response.status).toBe(status);
    expect(await t.storedBookings(household)).toHaveLength(status === 201 ? 1 : 0);
  });

  it('needs a session and the CSRF token', async () => {
    const path = `/api/households/${hid}/bookings`;
    expect((await request(t.server).post(path).set(SAME_ORIGIN).send(body())).status).toBe(401);
    const forged = await create('admin', body()).set('X-CSRF-Token', 'forged');
    expect(forged.status).toBe(403);
    expect(forged.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
    expect(await t.storedBookings(hid)).toEqual([]);
  });

  it('logs neither notes nor amounts', async () => {
    const logs = await captureLogs(async () => {
      await create('editor', body({ amountCents: 7_654_321, note: 'Geheimnotiz' }));
      await create('editor', body({ type: 'out', amountCents: 98_765_432, note: 'Geheimnotiz' }));
    });
    expect(logs).toContain('/api/households/:hid/bookings');
    expect(logs).not.toMatch(/geheimnotiz|7654321|98765432/i);
  });
});
