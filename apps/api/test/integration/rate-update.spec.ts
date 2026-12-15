import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Rate } from '../../src/rates/rate.entity.js';
import type { Person } from './account-support.js';
import { fieldCodes } from './goal-support.js';
import { RatesTestApp, type RateWriteBody } from './rate-support.js';
import { SAME_ORIGIN, seedAccount, seedBooking, seedGoal, seedRate } from './support.js';
import { inTimeZone } from './time-zone.js';

describe('PATCH /api/rates/:id (B07)', () => {
  inTimeZone('Pacific/Apia');
  const t = new RatesTestApp();
  let hid: string;
  let goal: string;
  let rate: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());

  /** A monthly rate since October that booked its two dates up to today, 2026-12-14. */
  const seedRunning = async (householdId: string, goalId: string, values: Partial<Rate> = {}) => {
    const id = await seedRate(t.app, householdId, goalId, {
      startDate: '2026-11-14',
      executedCount: 2,
      lastRunOn: '2026-12-14',
      createdBy: t.users.editor.id,
      ...values,
    });
    for (const bookingDate of ['2026-11-14', '2026-12-14']) {
      await seedBooking(t.app, householdId, goalId, {
        source: 'rate',
        rateId: id,
        amountCents: 4_500,
        bookingDate,
      });
    }
    return id;
  };

  beforeEach(async () => {
    hid = await t.household();
    goal = await seedGoal(t.app, hid, await seedAccount(t.app, hid), { targetCents: 1_000_000 });
    rate = await seedRunning(hid, goal);
  });

  const update = (person: Person, values: object, id = rate) =>
    t.send(person, 'patch', `/rates/${id}`).send(values);
  const stored = async () => (await t.storedRates(hid)).find(({ id }) => id === rate)!;

  it('changes the amount of the dates to come and keeps what was booked', async () => {
    const response = await update('editor', { amountCents: 9_000 });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      rate: expect.objectContaining({
        id: rate,
        amountCents: 9_000,
        startDate: '2026-11-14',
        executedCount: 2,
        bookedCents: 9_000,
        nextDate: '2027-01-14',
      }),
      goals: [expect.objectContaining({ id: goal, savedCents: 9_000 })],
      events: [],
    });
    expect(await stored()).toMatchObject({
      amountCents: 9_000,
      executedCount: 2,
      lastRunOn: '2026-12-14',
      createdBy: t.users.editor.id,
    });
    expect(await t.storedBookings(hid)).toHaveLength(2);
  });

  it('counts the dates from a new start date and rhythm, never before the last run', async () => {
    const response = await update('admin', {
      startDate: '2026-12-20',
      rhythm: { type: 'custom', every: 2, unit: 'week' },
    });
    expect(response.status).toBe(200);
    expect((response.body as RateWriteBody).rate).toMatchObject({
      startDate: '2026-12-20',
      rhythm: { type: 'custom', every: 2, unit: 'week' },
      nextDate: '2026-12-20',
    });
    // The bookings stay the rate's, made by its creator.
    expect(await stored()).toMatchObject({ createdBy: t.users.editor.id });
  });

  it('takes an unchanged start date in the past, but no other one', async () => {
    expect((await update('editor', { startDate: '2026-11-14', amountCents: 1 })).status).toBe(200);
    const response = await update('editor', { startDate: '2026-12-13' });
    expect(response.status).toBe(400);
    expect(fieldCodes(response)).toEqual({ startDate: 'DATE_IN_PAST' });
  });

  it('books a new start date of today at once, a date booked today not again', async () => {
    const fresh = await seedRate(t.app, hid, goal, { startDate: '2026-12-20', amountCents: 500 });
    const response = await update('editor', { startDate: '2026-12-14' }, fresh);
    expect(response.body).toMatchObject({
      rate: { executedCount: 1, bookedCents: 500, nextDate: '2027-01-14' },
      goals: [{ savedCents: 9_500 }],
    });
    const again = await update('editor', { startDate: '2026-12-14' });
    expect(again.body).toMatchObject({ rate: { executedCount: 2, nextDate: '2027-01-14' } });
    expect(await t.storedBookings(hid)).toHaveLength(3);
  });

  it('refuses an end date before the start date, also the stored one', async () => {
    const response = await update('editor', { endRule: { type: 'date', date: '2026-11-13' } });
    expect(fieldCodes(response)).toEqual({ 'endRule.date': 'END_BEFORE_START' });
    const both = await update('editor', {
      startDate: '2027-01-10',
      endRule: { type: 'date', date: '2027-01-09' },
    });
    expect(fieldCodes(both)).toEqual({ 'endRule.date': 'END_BEFORE_START' });
  });

  it('ends a rate at once whose end date has passed', async () => {
    const response = await update('editor', { endRule: { type: 'date', date: '2026-12-13' } });
    expect(response.status).toBe(200);
    expect((response.body as RateWriteBody).rate).toMatchObject({
      status: 'ended',
      endedAt: '2026-12-14',
      nextDate: null,
    });
  });

  it('refuses a number of deposits below those made and ends the rate at that number', async () => {
    const below = await update('editor', { endRule: { type: 'count', count: 1 } });
    expect(below.status).toBe(400);
    expect(below.body).toMatchObject({
      errors: { 'endRule.count': { code: 'COUNT_BELOW_EXECUTED', params: { executedCount: 2 } } },
    });
    const equal = await update('editor', { endRule: { type: 'count', count: 2 } });
    expect((equal.body as RateWriteBody).rate).toMatchObject({ status: 'ended', executedCount: 2 });
    expect(await stored()).toMatchObject({ status: 'ended', endedAt: '2026-12-14' });
  });

  it('refuses to edit an ended rate', async () => {
    const ended = await seedRate(t.app, hid, goal, { status: 'ended', endedAt: '2026-12-01' });
    const response = await update('editor', { amountCents: 100 }, ended);
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ code: ErrorCode.RATE_ENDED });
  });

  it('changes nothing without fields', async () => {
    const before = await stored();
    expect((await update('editor', {})).status).toBe(200);
    expect(await stored()).toEqual(before);
  });

  it.each<[string, object, Record<string, string>]>([
    ['no amount', { amountCents: null }, { amountCents: 'IS_INT' }],
    ['an amount of 0', { amountCents: 0 }, { amountCents: 'MIN' }],
    ['no repeat as rhythm', { rhythm: { type: 'none' } }, { 'rhythm.type': 'IS_IN' }],
    ['no start date', { startDate: null }, { startDate: 'IS_DATE_STRING' }],
    ['no end rule', { endRule: null }, { endRule: 'IS_OBJECT' }],
    ['a count of 1000', { endRule: { type: 'count', count: 1_000 } }, { 'endRule.count': 'MAX' }],
    ['another id', { id: randomUUID() }, { id: 'UNKNOWN_FIELD' }],
    ['another goal', { goalId: randomUUID() }, { goalId: 'UNKNOWN_FIELD' }],
  ])('refuses %s', async (_, values, errors) => {
    const before = await stored();
    const response = await update('editor', values);
    expect(response.status).toBe(400);
    expect(fieldCodes(response)).toEqual(errors);
    expect(await stored()).toEqual(before);
  });

  it('answers 404 for a rate that is missing or of another household', async () => {
    const other = t.users.stranger.householdId;
    const foreign = await seedRate(
      t.app,
      other,
      await seedGoal(t.app, other, await seedAccount(t.app, other)),
    );
    for (const id of [randomUUID(), foreign, 'not-a-uuid']) {
      expect((await update('editor', { amountCents: 1 }, id)).status).toBe(404);
    }
    expect((await update('stranger', { amountCents: 1 })).status).toBe(404);
    expect((await t.storedRates(other))[0]).toMatchObject({ amountCents: 4_500 });
  });

  it.each<[Person, { goals?: boolean; rates?: boolean }, number]>([
    ['admin', { goals: false, rates: false }, 200],
    ['editor', {}, 200],
    ['editor', { rates: false }, 404],
    ['editor', { goals: false }, 404],
    ['viewer', {}, 403],
    ['viewer', { rates: false }, 404],
  ])('answers %s with the sharing %j: %i', async (person, sharing, status) => {
    const household = await t.household(sharing);
    const id = await seedRunning(
      household,
      await seedGoal(t.app, household, await seedAccount(t.app, household)),
    );
    const response = await update(person, { amountCents: 1 }, id);
    expect(response.status).toBe(status);
    expect((await t.storedRates(household))[0]?.amountCents).toBe(status === 200 ? 1 : 4_500);
  });

  it('needs a session and the CSRF token', async () => {
    const path = `/api/rates/${rate}`;
    expect((await request(t.server).patch(path).set(SAME_ORIGIN).send({})).status).toBe(401);
    const forged = await update('admin', { amountCents: 1 }).set('X-CSRF-Token', 'forged');
    expect(forged.status).toBe(403);
    expect(forged.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
  });
});
