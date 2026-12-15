import { randomUUID } from 'node:crypto';
import {
  ErrorCode,
  type GoalCreateRequest,
  MAX_CALENDAR_DATE,
  MAX_GOAL_TARGET_CENTS,
  MIN_CALENDAR_DATE,
  type RepeatRule,
} from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import type { Person } from './account-support.js';
import { GoalsTestApp, fieldCodes } from './goal-support.js';
import { SAME_ORIGIN, captureLogs, seedAccount } from './support.js';
import { inTimeZone } from './time-zone.js';

describe('POST /api/households/:hid/goals (B01)', () => {
  inTimeZone('Pacific/Apia');
  const t = new GoalsTestApp();
  let hid: string;
  let account: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    account = await seedAccount(t.app, hid);
  });

  const body = (values: Partial<GoalCreateRequest> = {}): GoalCreateRequest => ({
    id: uuidv7(t.clock.now()),
    name: 'Urlaub',
    icon: 'plane',
    accountId: account,
    targetCents: 240_000,
    ...values,
  });
  const create = (person: Person, values: object, householdId = hid) =>
    t.send(person, 'post', `/households/${householdId}/goals`).send(values);

  it('creates a goal', async () => {
    const sent = body({
      name: '  Urlaub ',
      dueDate: '2027-06-30',
      repeatRule: { type: 'custom', every: 2, unit: 'year' },
    });
    const response = await create('editor', sent);
    expect(response.status).toBe(201);
    const expected = {
      id: sent.id,
      householdId: hid,
      accountId: account,
      name: 'Urlaub',
      icon: 'plane',
      targetCents: 240_000,
      dueDate: '2027-06-30',
      repeatRule: { type: 'custom', every: 2, unit: 'year' },
    };
    const now = t.clock.now();
    expect(response.body).toEqual({
      ...expected,
      cycleNo: 1,
      savedCents: 0,
      rates: { activeCount: 0, single: null },
      createdAt: now.toISOString(),
    });
    expect(await t.storedGoals(hid)).toEqual([
      {
        ...expected,
        dueAnchor: '2027-06-30',
        cycleNo: 1,
        dueChosenCycleNo: 1,
        createdBy: t.users.editor.id,
        createdAt: now,
      },
    ]);
  });

  it('needs no due date and no repeat rule; `null` is no date either', async () => {
    const response = await create('admin', body());
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ dueDate: null, repeatRule: { type: 'none' } });
    const explicit = await create('admin', body({ name: 'Auto', dueDate: null }));
    expect(explicit.body).toMatchObject({ dueDate: null });
  });

  it('answers with stored ids, however the request spells them', async () => {
    const sent = body();
    const response = await create(
      'editor',
      { ...sent, id: sent.id.toUpperCase(), accountId: account.toUpperCase() },
      hid.toUpperCase(),
    );
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ id: sent.id, accountId: account, householdId: hid });
  });

  it('works in the private household', async () => {
    const { householdId } = t.users.viewer;
    const accountId = await seedAccount(t.app, householdId);
    expect((await create('viewer', body({ accountId }), householdId)).status).toBe(201);
  });

  it.each([MIN_CALENDAR_DATE, '2011-12-30', '2026-12-13', '2028-02-29', MAX_CALENDAR_DATE])(
    'stores the due date %s as it is, also in the past',
    async (dueDate) => {
      const response = await create('admin', body({ dueDate }));
      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({ dueDate });
      expect(
        await t.dataSource.query('SELECT due_date::text FROM goal WHERE household_id = $1', [hid]),
      ).toEqual([{ due_date: dueDate }]);
    },
  );

  it.each<[RepeatRule]>([
    [{ type: 'weekly' }],
    [{ type: 'halfyearly' }],
    [{ type: 'custom', every: 1, unit: 'day' }],
    [{ type: 'custom', every: 999, unit: 'month' }],
  ])('repeats %j, also without a due date', async (repeatRule) => {
    const response = await create('admin', body({ repeatRule }));
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ dueDate: null });
    expect((response.body as { repeatRule: object }).repeatRule).toEqual(repeatRule);
  });

  it.each<[string, object, Record<string, string>]>([
    [
      'no fields',
      {
        id: undefined,
        name: undefined,
        icon: undefined,
        accountId: undefined,
        targetCents: undefined,
      },
      {
        id: 'IS_UUID',
        name: 'IS_NOT_EMPTY',
        icon: 'IS_IN',
        accountId: 'IS_UUID',
        targetCents: 'IS_INT',
      },
    ],
    ['a blank name', { name: '  ' }, { name: 'IS_NOT_EMPTY' }],
    ['a name of 61 characters', { name: 'x'.repeat(61) }, { name: 'MAX_LENGTH' }],
    [
      'a name of 61 code points that validator.js counts as 60',
      { name: `${'x'.repeat(59)}\u2764\uFE0F` },
      { name: 'MAX_LENGTH' },
    ],
    ['a name of two lines', { name: 'Urlaub\nSommer' }, { name: 'MATCHES' }],
    ['an unknown icon', { icon: 'rocket' }, { icon: 'IS_IN' }],
    ['no account', { accountId: null }, { accountId: 'IS_UUID' }],
    ['a target of nothing', { targetCents: 0 }, { targetCents: 'MIN' }],
    ['half a cent', { targetCents: 0.5 }, { targetCents: 'IS_INT' }],
    ['a target as text', { targetCents: '100' }, { targetCents: 'IS_INT' }],
    ['too much', { targetCents: MAX_GOAL_TARGET_CENTS + 1 }, { targetCents: 'MAX' }],
    ['a day that does not exist', { dueDate: '2027-02-29' }, { dueDate: 'IS_DATE_STRING' }],
    ['a due date with a time', { dueDate: '2027-06-30T00:00:00Z' }, { dueDate: 'IS_DATE_STRING' }],
    ['a due date before 2000', { dueDate: '1999-12-31' }, { dueDate: 'IS_DATE_STRING' }],
    ['a due date after 2199', { dueDate: '2200-01-01' }, { dueDate: 'IS_DATE_STRING' }],
    ['an empty due date', { dueDate: '' }, { dueDate: 'IS_DATE_STRING' }],
    ['no repeat rule', { repeatRule: null }, { repeatRule: 'IS_OBJECT' }],
    ['a repeat rule as text', { repeatRule: 'weekly' }, { repeatRule: 'IS_OBJECT' }],
    ['a list of repeat rules', { repeatRule: [{ type: 'weekly' }] }, { repeatRule: 'IS_OBJECT' }],
    ['an unknown rhythm', { repeatRule: { type: 'daily' } }, { 'repeatRule.type': 'IS_IN' }],
    ['an empty repeat rule', { repeatRule: {} }, { 'repeatRule.type': 'IS_IN' }],
    [
      'a custom rhythm without number and unit',
      { repeatRule: { type: 'custom' } },
      { 'repeatRule.every': 'IS_INT', 'repeatRule.unit': 'IS_IN' },
    ],
    [
      'every 0 hours',
      { repeatRule: { type: 'custom', every: 0, unit: 'hour' } },
      { 'repeatRule.every': 'MIN', 'repeatRule.unit': 'IS_IN' },
    ],
    [
      'every 1000 days',
      { repeatRule: { type: 'custom', every: 1000, unit: 'day' } },
      { 'repeatRule.every': 'MAX' },
    ],
    [
      'a number and a unit without "custom"',
      { repeatRule: { type: 'weekly', every: 2, unit: 'week' } },
      { 'repeatRule.every': 'UNKNOWN_FIELD', 'repeatRule.unit': 'UNKNOWN_FIELD' },
    ],
    [
      'another field in the repeat rule',
      { repeatRule: { type: 'weekly', from: '2027-01-01' } },
      { 'repeatRule.from': 'UNKNOWN_FIELD' },
    ],
    ['an id of version 4', { id: randomUUID() }, { id: 'IS_UUID' }],
    [
      'an old id',
      { id: uuidv7(new Date('2026-12-13T08:59:59Z')) },
      { id: 'CLIENT_ID_OUT_OF_WINDOW' },
    ],
    [
      'fields of the server',
      { householdId: randomUUID(), createdBy: randomUUID(), cycleNo: 2 },
      { createdBy: 'UNKNOWN_FIELD', cycleNo: 'UNKNOWN_FIELD', householdId: 'UNKNOWN_FIELD' },
    ],
  ])('refuses %s', async (_, values, errors) => {
    const response = await create('admin', { ...body(), ...values });
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: ErrorCode.VALIDATION_FAILED });
    expect(fieldCodes(response)).toEqual(errors);
    expect(await t.storedGoals(hid)).toEqual([]);
  });

  it('refuses a name of the household, without regard to case', async () => {
    await create('admin', body());
    const response = await create('editor', body({ name: ' URLAUB' }));
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      code: ErrorCode.VALIDATION_FAILED,
      errors: { name: { code: 'GOAL_NAME_TAKEN', params: {} } },
    });
    expect(await t.storedGoals(hid)).toHaveLength(1);
  });

  it('gives one answer for an account that is missing, of another household or not shared', async () => {
    const elsewhere = await seedAccount(t.app, t.users.stranger.householdId);
    // The editor is a member of this one too, but it is not the household of the goal.
    const ownElsewhere = await seedAccount(t.app, t.users.editor.householdId);
    const hidden = await t.household({ balances: false });
    const hiddenAccount = await seedAccount(t.app, hidden, { ownerId: t.users.editor.id });
    const answers = [
      await create('editor', body({ accountId: randomUUID() })),
      await create('editor', body({ accountId: elsewhere })),
      await create('editor', body({ accountId: ownElsewhere })),
      await create('editor', body({ accountId: hiddenAccount }), hidden),
      await create('editor', body({ accountId: randomUUID() }), hidden),
    ];
    for (const response of answers) {
      expect(response.status).toBe(400);
      expect(response.body).toEqual(answers[0]!.body);
    }
    expect(answers[0]!.body).toMatchObject({
      code: ErrorCode.VALIDATION_FAILED,
      errors: { accountId: { code: 'ACCOUNT_UNKNOWN', params: {} } },
    });
    for (const household of [hid, hidden]) expect(await t.storedGoals(household)).toEqual([]);
  });

  it.each<[Person, boolean, boolean, number]>([
    ['admin', true, true, 201],
    ['admin', false, false, 201],
    ['editor', true, true, 201],
    ['editor', true, false, 400],
    ['editor', false, true, 404],
    ['viewer', true, true, 403],
    ['viewer', true, false, 403],
    ['viewer', false, true, 404],
    ['stranger', true, true, 404],
  ])(
    'answers %s with shared goals %s and balances %s: %i',
    async (person, goals, balances, status) => {
      const household = await t.household({ goals, balances });
      const accountId = await seedAccount(t.app, household);
      const response = await create(person, body({ accountId }), household);
      expect(response.status).toBe(status);
      expect(await t.storedGoals(household)).toHaveLength(status === 201 ? 1 : 0);
    },
  );

  it('needs a session and the CSRF token', async () => {
    const path = `/api/households/${hid}/goals`;
    expect((await request(t.server).post(path).set(SAME_ORIGIN).send(body())).status).toBe(401);
    const forged = await create('admin', body()).set('X-CSRF-Token', 'forged');
    expect(forged.status).toBe(403);
    expect(forged.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
    expect(await t.storedGoals(hid)).toEqual([]);
  });

  it('logs neither names nor amounts', async () => {
    const logs = await captureLogs(async () => {
      await create('editor', body({ name: 'Geheimziel', targetCents: 7_654_321 }));
      await create('editor', body({ name: 'Geheimziel', targetCents: 7_654_321 }));
    });
    expect(logs).toContain('/api/households/:hid/goals');
    expect(logs).not.toMatch(/geheimziel|7654321/i);
  });
});
