import { randomUUID } from 'node:crypto';
import {
  ErrorCode,
  MAX_CALENDAR_DATE,
  MAX_RATE_CENTS,
  type RateCreateRequest,
} from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import type { Person } from './account-support.js';
import { fieldCodes } from './goal-support.js';
import { RatesTestApp, type RateWriteBody } from './rate-support.js';
import {
  SAME_ORIGIN,
  captureLogs,
  seedAccount,
  seedBooking,
  seedGoal,
  seedRate,
} from './support.js';
import { inTimeZone } from './time-zone.js';

const HOUR = 60 * 60 * 1000;

describe('POST /api/goals/:id/rates (B06)', () => {
  inTimeZone('Pacific/Apia');
  const t = new RatesTestApp();
  let hid: string;
  let goal: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    goal = await seedGoal(t.app, hid, await seedAccount(t.app, hid), { targetCents: 100_000 });
  });

  // The clock of the tests is 2026-12-14T09:00Z: 10:00 in Berlin, 22:00 in Apia.
  const body = (values: Partial<RateCreateRequest> = {}): RateCreateRequest => ({
    id: uuidv7(t.clock.now()),
    amountCents: 4_500,
    rhythm: { type: 'monthly' },
    startDate: '2026-12-15',
    ...values,
  });
  const create = (person: Person, values: object, goalId = goal) =>
    t.send(person, 'post', `/goals/${goalId}/rates`).send(values);
  /** Runs `action` with the clock moved by `ms`, then moves it back. */
  const later = async <T>(ms: number, action: () => Promise<T>): Promise<T> => {
    t.clock.advance(ms);
    try {
      return await action();
    } finally {
      t.clock.advance(-ms);
    }
  };

  it('creates a rate that starts tomorrow and books nothing yet', async () => {
    const sent = body({ endRule: { type: 'count', count: 12 } });
    const response = await create('editor', sent);
    expect(response.status).toBe(201);
    const now = t.clock.now();
    expect(response.body).toEqual({
      rate: {
        id: sent.id,
        goalId: goal,
        amountCents: 4_500,
        rhythm: { type: 'monthly' },
        startDate: '2026-12-15',
        endRule: { type: 'count', count: 12 },
        status: 'active',
        endedAt: null,
        executedCount: 0,
        lastRunOn: null,
        bookedCents: 0,
        nextDate: '2026-12-15',
        createdAt: now.toISOString(),
      },
      goals: [expect.objectContaining({ id: goal, savedCents: 0 })],
      events: [],
    });
    expect(await t.storedRates(hid)).toEqual([
      {
        id: sent.id,
        householdId: hid,
        goalId: goal,
        amountCents: 4_500,
        rhythm: { type: 'monthly' },
        startDate: '2026-12-15',
        endRule: { type: 'count', count: 12 },
        executedCount: 0,
        lastRunOn: null,
        status: 'active',
        endedAt: null,
        createdBy: t.users.editor.id,
        createdAt: now,
      },
    ]);
    expect(await t.storedBookings(hid)).toEqual([]);
  });

  it('books the first deposit at once when it starts today, in Berlin', async () => {
    const sent = body({ startDate: '2026-12-14', amountCents: 100_000 });
    const response = await create('admin', sent);
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      rate: {
        executedCount: 1,
        lastRunOn: '2026-12-14',
        bookedCents: 100_000,
        nextDate: '2027-01-14',
      },
      goals: [{ id: goal, savedCents: 100_000 }],
      events: [{ type: 'goalReached', goalId: goal, cycleNo: 1 }],
    });
    expect(await t.storedBookings(hid)).toMatchObject([
      {
        goalId: goal,
        type: 'in',
        amountCents: 100_000,
        bookingDate: '2026-12-14',
        source: 'rate',
        rateId: sent.id,
        createdBy: t.users.admin.id,
      },
    ]);
  });

  it('ends at once a rate until the goal when the goal is reached already', async () => {
    await seedBooking(t.app, hid, goal, { amountCents: 100_000 });
    const response = await create(
      'editor',
      body({ startDate: '2026-12-14', endRule: { type: 'goal' } }),
    );
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      rate: { status: 'ended', endedAt: '2026-12-14', executedCount: 0, nextDate: null },
      events: [],
    });
  });

  it('takes the day in Berlin as today, whatever the zone of the server', async () => {
    // 23:30 UTC is 00:30 of the next day in Berlin.
    await later(14.5 * HOUR, async () => {
      const response = await create('editor', body({ startDate: '2026-12-14' }));
      expect(fieldCodes(response)).toEqual({ startDate: 'DATE_IN_PAST' });
      const tomorrow = await create('editor', body({ startDate: '2026-12-15' }));
      expect(tomorrow.body).toMatchObject({ rate: { executedCount: 1 } });
    });
  });

  it.each<[RateCreateRequest['rhythm'], string]>([
    [{ type: 'weekly' }, '2026-12-21'],
    [{ type: 'quarterly' }, '2027-03-14'],
    [{ type: 'halfyearly' }, '2027-06-14'],
    [{ type: 'yearly' }, '2027-12-14'],
    [{ type: 'custom', every: 3, unit: 'day' }, '2026-12-17'],
  ])('repeats %j', async (rhythm, next) => {
    const response = await create('editor', body({ rhythm, startDate: '2026-12-14' }));
    expect(response.status).toBe(201);
    expect((response.body as RateWriteBody).rate).toMatchObject({ rhythm, nextDate: next });
  });

  it('takes an end date on the start date and the latest date', async () => {
    for (const date of ['2026-12-15', MAX_CALENDAR_DATE]) {
      const response = await create('editor', body({ endRule: { type: 'date', date } }));
      expect(response.status).toBe(201);
    }
    const last = await create('editor', body({ startDate: MAX_CALENDAR_DATE }));
    expect(last.status).toBe(201);
  });

  it.each<[string, object, Record<string, string>]>([
    ['no amount', { amountCents: undefined }, { amountCents: 'IS_INT' }],
    ['an amount of 0', { amountCents: 0 }, { amountCents: 'MIN' }],
    ['too large an amount', { amountCents: MAX_RATE_CENTS + 1 }, { amountCents: 'MAX' }],
    ['cents with a fraction', { amountCents: 1.5 }, { amountCents: 'IS_INT' }],
    ['no rhythm', { rhythm: undefined }, { rhythm: 'IS_OBJECT' }],
    ['no repeat as rhythm', { rhythm: { type: 'none' } }, { 'rhythm.type': 'IS_IN' }],
    [
      'a custom rhythm without unit',
      { rhythm: { type: 'custom', every: 2 } },
      { 'rhythm.unit': 'IS_IN' },
    ],
    [
      'every with a fixed rhythm',
      { rhythm: { type: 'weekly', every: 2 } },
      { 'rhythm.every': 'UNKNOWN_FIELD' },
    ],
    ['no start date', { startDate: undefined }, { startDate: 'IS_DATE_STRING' }],
    ['a start date yesterday', { startDate: '2026-12-13' }, { startDate: 'DATE_IN_PAST' }],
    [
      'a start date after the calendar',
      { startDate: '2200-01-01' },
      { startDate: 'IS_DATE_STRING' },
    ],
    ['an end rule as text', { endRule: 'never' }, { endRule: 'IS_OBJECT' }],
    ['an unknown end', { endRule: { type: 'soon' } }, { 'endRule.type': 'IS_IN' }],
    ['an end date missing', { endRule: { type: 'date' } }, { 'endRule.date': 'IS_DATE_STRING' }],
    [
      'an end date before the start',
      { endRule: { type: 'date', date: '2026-12-14' } },
      { 'endRule.date': 'END_BEFORE_START' },
    ],
    [
      'a count with the end date',
      { endRule: { type: 'date', date: '2027-01-01', count: 2 } },
      { 'endRule.count': 'UNKNOWN_FIELD' },
    ],
    ['a count of 0', { endRule: { type: 'count', count: 0 } }, { 'endRule.count': 'MIN' }],
    ['a count of 1000', { endRule: { type: 'count', count: 1_000 } }, { 'endRule.count': 'MAX' }],
    [
      'a date with no end',
      { endRule: { type: 'never', date: '2027-01-01' } },
      { 'endRule.date': 'UNKNOWN_FIELD' },
    ],
    ['an unknown field', { note: 'Sparen' }, { note: 'UNKNOWN_FIELD' }],
    ['an id that is no UUID v7', { id: randomUUID() }, { id: 'IS_UUID' }],
  ])('refuses %s', async (_, values, errors) => {
    const response = await create('editor', { ...body(), ...values });
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: ErrorCode.VALIDATION_FAILED });
    expect(fieldCodes(response)).toEqual(errors);
    expect(await t.storedRates(hid)).toEqual([]);
  });

  it('refuses an id from long ago', async () => {
    const response = await create('editor', body({ id: uuidv7(new Date('2026-12-12T08:59:00Z')) }));
    expect(fieldCodes(response)).toEqual({ id: 'CLIENT_ID_OUT_OF_WINDOW' });
  });

  it('takes ten active rates per goal; ended ones do not count', async () => {
    for (let index = 0; index < 9; index += 1) await seedRate(t.app, hid, goal);
    await seedRate(t.app, hid, goal, { status: 'ended', endedAt: '2026-12-01' });
    await seedRate(t.app, hid, await seedGoal(t.app, hid, await seedAccount(t.app, hid)));
    expect((await create('editor', body())).status).toBe(201);
    const response = await create('editor', body());
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({
      code: ErrorCode.RATE_LIMIT_REACHED,
      params: { limit: 10 },
    });
  });

  it('answers a repeated request with the rate, also on a later day, and books nothing twice', async () => {
    const sent = body({ startDate: '2026-12-14' });
    expect((await create('editor', sent)).status).toBe(201);
    const again = await later(20 * HOUR, () =>
      create('editor', { ...sent, id: sent.id.toUpperCase() }),
    );
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({
      rate: { id: sent.id, executedCount: 1, bookedCents: 4_500 },
      goals: [{ id: goal, savedCents: 4_500 }],
      events: [],
    });
    expect(await t.storedBookings(hid)).toHaveLength(1);
  });

  it.each<[string, object]>([
    ['another amount', { amountCents: 4_501 }],
    ['another rhythm', { rhythm: { type: 'weekly' } }],
    ['another start date', { startDate: '2026-12-16' }],
    ['another end', { endRule: { type: 'goal' } }],
  ])('refuses the id of a rate with %s', async (_, values) => {
    const sent = body();
    await create('editor', sent);
    const response = await create('editor', { ...sent, ...values });
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ code: ErrorCode.ID_CONFLICT });
  });

  it('refuses the id of a rate of somebody else, of another goal and of another household', async () => {
    const sent = body();
    await create('editor', sent);
    const otherGoal = await seedGoal(t.app, hid, await seedAccount(t.app, hid));
    const other = await t.household();
    const foreign = await seedRate(
      t.app,
      other,
      await seedGoal(t.app, other, await seedAccount(t.app, other)),
      { id: uuidv7(t.clock.now()) },
    );
    for (const [person, values, goalId] of [
      ['admin', sent, goal],
      ['editor', sent, otherGoal],
      ['editor', { ...sent, id: foreign }, goal],
    ] as const) {
      const response = await create(person, values, goalId);
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: ErrorCode.ID_CONFLICT });
    }
    expect(await t.storedRates(hid)).toHaveLength(1);
  });

  it('answers 404 for a goal that is missing or of another household', async () => {
    // The private household of the stranger: the others are not members.
    const other = t.users.stranger.householdId;
    const foreign = await seedGoal(t.app, other, await seedAccount(t.app, other));
    for (const goalId of [randomUUID(), foreign, 'not-a-uuid']) {
      const response = await create('editor', body(), goalId);
      expect(response.status).toBe(404);
    }
    expect(await t.storedRates(other)).toEqual([]);
  });

  it.each<[Person, { goals?: boolean; rates?: boolean }, number]>([
    ['admin', { goals: false, rates: false }, 201],
    ['editor', {}, 201],
    ['editor', { rates: false }, 404],
    ['editor', { goals: false }, 404],
    ['viewer', {}, 403],
    ['viewer', { rates: false }, 404],
    ['stranger', {}, 404],
  ])('answers %s with the sharing %j: %i', async (person, sharing, status) => {
    const household = await t.household(sharing);
    const goalId = await seedGoal(t.app, household, await seedAccount(t.app, household));
    const response = await create(person, body(), goalId);
    expect(response.status).toBe(status);
    expect(await t.storedRates(household)).toHaveLength(status === 201 ? 1 : 0);
  });

  it('needs a session and the CSRF token', async () => {
    const path = `/api/goals/${goal}/rates`;
    expect((await request(t.server).post(path).set(SAME_ORIGIN).send(body())).status).toBe(401);
    const forged = await create('admin', body()).set('X-CSRF-Token', 'forged');
    expect(forged.status).toBe(403);
    expect(forged.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
    expect(await t.storedRates(hid)).toEqual([]);
  });

  it('logs no amounts', async () => {
    const logs = await captureLogs(async () => {
      await create('editor', body({ amountCents: 7_654_321, startDate: '2026-12-14' }));
    });
    expect(logs).toContain('/api/goals/:id/rates');
    expect(logs).not.toMatch(/7654321/);
  });
});
