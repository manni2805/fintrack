import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Goal } from '../../src/goals/goal.entity.js';
import type { Person } from './account-support.js';
import { GoalsTestApp, fieldCodes } from './goal-support.js';
import { SAME_ORIGIN, captureLogs, seedAccount, seedBooking, seedGoal } from './support.js';
import { inTimeZone } from './time-zone.js';

describe('changing a savings goal (B02, S03)', () => {
  inTimeZone('Pacific/Apia');
  const t = new GoalsTestApp();
  let hid: string;
  let account: string;
  let id: string;

  /** A goal with every column set. */
  const seed = (householdId: string, accountId: string, values: Partial<Goal> = {}) =>
    seedGoal(t.app, householdId, accountId, {
      name: 'Urlaub',
      icon: 'plane',
      targetCents: 240_000,
      dueDate: '2011-12-30',
      repeatRule: { type: 'custom', every: 2, unit: 'year' },
      createdBy: t.users.editor.id,
      ...values,
    });
  /** Another household with one account and one goal, as the current one. */
  const useHousehold = async (sharing: { goals?: boolean; balances?: boolean } = {}) => {
    hid = await t.household(sharing);
    account = await seedAccount(t.app, hid);
    id = await seed(hid, account);
  };
  const read = async () => (await t.storedGoals(hid))[0]!;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(() => useHousehold());

  type Method = 'patch' | 'delete';
  const call = (person: Person, method: Method, goalId: string, body?: object) => {
    const pending = t.send(person, method, `/goals/${goalId}`);
    return body === undefined ? pending : pending.send(body);
  };
  const patch = (person: Person, body: object) => call(person, 'patch', id, body);

  describe.each<[Method, object | undefined, number]>([
    ['patch', { name: 'Neu' }, 200],
    ['delete', undefined, 204],
  ])('%s /api/goals/:id', (method, body, done) => {
    it('answers 404 for another household, a missing and a malformed id', async () => {
      const before = await read();
      for (const [person, goalId] of [
        ['stranger', id],
        ['admin', randomUUID()],
        ['admin', 'not-a-uuid'],
      ] as const) {
        const response = await call(person, method, goalId, body);
        expect(response.status).toBe(404);
        expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
      }
      expect(await read()).toEqual(before);
    });

    it('needs a session and the CSRF token', async () => {
      const before = await read();
      const client = request(t.server);
      const anonymous = await client[method](`/api/goals/${id}`).set(SAME_ORIGIN).send(body);
      expect(anonymous.status).toBe(401);
      const forged = await call('admin', method, id, body).set('X-CSRF-Token', 'forged');
      expect(forged.status).toBe(403);
      expect(forged.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
      expect(await read()).toEqual(before);
    });

    // Whether the accounts are visible does not matter here.
    it.each<[Person, boolean, boolean, number]>([
      ['admin', true, true, done],
      ['admin', false, false, done],
      ['editor', true, true, done],
      ['editor', true, false, done],
      ['editor', false, true, 404],
      ['viewer', true, true, 403],
      ['viewer', false, true, 404],
    ])(
      'answers %s with shared goals %s and balances %s: %i',
      async (person, goals, balances, status) => {
        await useHousehold({ goals, balances });
        const before = await read();
        expect((await call(person, method, id, body)).status).toBe(status);
        if (status >= 400) expect(await read()).toEqual(before);
      },
    );
  });

  describe('PATCH /api/goals/:id', () => {
    it('changes only the fields sent', async () => {
      const before = await read();
      const response = await patch('editor', { name: ' Sommerurlaub ' });
      expect(response.status).toBe(200);
      expect(before.createdBy).toBe(t.users.editor.id);
      expect(response.body).toEqual({
        id,
        householdId: hid,
        accountId: account,
        name: 'Sommerurlaub',
        icon: before.icon,
        targetCents: before.targetCents,
        dueDate: before.dueDate,
        repeatRule: before.repeatRule,
        cycleNo: 1,
        savedCents: 0,
        rates: { activeCount: 0, single: null },
        createdAt: before.createdAt.toISOString(),
      });
      expect(await read()).toEqual({ ...before, name: 'Sommerurlaub' });

      const changes = {
        icon: 'car',
        targetCents: 1,
        dueDate: '2030-02-28',
        repeatRule: { type: 'monthly' },
      } as const;
      await patch('admin', changes);
      expect(await read()).toEqual({
        ...before,
        name: 'Sommerurlaub',
        ...changes,
        dueAnchor: '2030-02-28',
      });
      await patch('admin', { dueDate: null, repeatRule: { type: 'none' } });
      expect(await read()).toMatchObject({ dueDate: null, repeatRule: { type: 'none' } });
    });

    describe('in a later cycle', () => {
      // The payout has moved the due date on: it is no longer the one the user chose.
      beforeEach(async () => {
        await t.dataSource.query(
          `UPDATE goal SET cycle_no = 3, due_date = '2027-02-28', due_anchor = '2026-01-31',
                           repeat_rule = '{"type": "monthly"}' WHERE id = $1`,
          [id],
        );
      });

      it.each<[string, object, object]>([
        ['another due date', { dueDate: '2027-03-05' }, { dueAnchor: '2027-03-05' }],
        ['no due date', { dueDate: null }, { dueAnchor: null }],
        ['another rhythm', { repeatRule: { type: 'weekly' } }, { dueAnchor: '2027-02-28' }],
      ])('counts from the due date after choosing %s', async (_, values, anchor) => {
        expect((await patch('editor', values)).status).toBe(200);
        expect(await read()).toMatchObject({ ...values, ...anchor, dueChosenCycleNo: 3 });
      });

      it('keeps the date to count from if the values sent are the stored ones', async () => {
        const before = await read();
        await patch('editor', {
          name: 'Neu',
          dueDate: '2027-02-28',
          repeatRule: { type: 'monthly' },
        });
        expect(await read()).toEqual({ ...before, name: 'Neu' });
      });
    });

    it('answers with the saved amount', async () => {
      await seedBooking(t.app, hid, id, { amountCents: 4_200 });
      expect((await patch('editor', { targetCents: 4_000 })).body).toMatchObject({
        savedCents: 4_200,
        targetCents: 4_000,
      });
    });

    it('changes nothing for an empty body', async () => {
      const before = await read();
      expect((await patch('admin', {})).status).toBe(200);
      expect(await read()).toEqual(before);
    });

    it('moves the goal to another account of the household', async () => {
      const other = await seedAccount(t.app, hid);
      const response = await patch('editor', { accountId: other.toUpperCase() });
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ accountId: other });
      expect((await read()).accountId).toBe(other);
    });

    it('gives one answer for an account that is missing or of another household', async () => {
      const before = await read();
      for (const accountId of [
        randomUUID(),
        await seedAccount(t.app, t.users.stranger.householdId),
        await seedAccount(t.app, t.users.editor.householdId),
      ]) {
        const response = await patch('editor', { name: 'Neu', accountId });
        expect(response.status).toBe(400);
        expect(fieldCodes(response)).toEqual({ accountId: 'ACCOUNT_UNKNOWN' });
      }
      expect(await read()).toEqual(before);
    });

    it('lets a member without the accounts edit the rest, but not choose an account', async () => {
      await useHousehold({ balances: false });
      const other = await seedAccount(t.app, hid, { ownerId: t.users.editor.id });
      const edited = await patch('editor', { name: 'Neu', targetCents: 5 });
      expect(edited.status).toBe(200);
      expect(edited.body).toMatchObject({ name: 'Neu', targetCents: 5, accountId: null });
      const before = await read();
      expect(before.accountId).toBe(account);
      // Also for the account the goal has: the answer must not confirm it.
      for (const accountId of [account, other, randomUUID()]) {
        const response = await patch('editor', { accountId });
        expect(response.status).toBe(400);
        expect(fieldCodes(response)).toEqual({ accountId: 'ACCOUNT_UNKNOWN' });
        expect(response.text).not.toContain(accountId);
      }
      expect(await read()).toEqual(before);
    });

    it.each<[string, object, Record<string, string>]>([
      ['no name', { name: null }, { name: 'IS_NOT_EMPTY' }],
      ['no icon', { icon: null }, { icon: 'IS_IN' }],
      ['no account', { accountId: null }, { accountId: 'IS_UUID' }],
      ['no target', { targetCents: null }, { targetCents: 'IS_INT' }],
      ['a target of 0', { targetCents: 0 }, { targetCents: 'MIN' }],
      ['no repeat rule', { repeatRule: null }, { repeatRule: 'IS_OBJECT' }],
      [
        'a number without its unit',
        { repeatRule: { type: 'custom', every: 2 } },
        { 'repeatRule.unit': 'IS_IN' },
      ],
      [
        'a number for "weekly"',
        { repeatRule: { type: 'weekly', every: 2 } },
        { 'repeatRule.every': 'UNKNOWN_FIELD' },
      ],
      ['a day that does not exist', { dueDate: '2027-02-30' }, { dueDate: 'IS_DATE_STRING' }],
      [
        'fields of the server',
        { id: randomUUID(), createdBy: randomUUID(), householdId: randomUUID() },
        { createdBy: 'UNKNOWN_FIELD', householdId: 'UNKNOWN_FIELD', id: 'UNKNOWN_FIELD' },
      ],
    ])('refuses %s', async (_, values, errors) => {
      const before = await read();
      const response = await patch('admin', values);
      expect(response.status).toBe(400);
      expect(fieldCodes(response)).toEqual(errors);
      expect(await read()).toEqual(before);
    });

    it('refuses the name of another goal, but not another spelling of its own', async () => {
      await seedGoal(t.app, hid, account, { name: 'Auto', createdAt: new Date('2027-01-01') });
      const taken = await patch('admin', { name: 'AUTO' });
      expect(taken.status).toBe(400);
      expect(fieldCodes(taken)).toEqual({ name: 'GOAL_NAME_TAKEN' });
      expect((await patch('admin', { name: 'URLAUB' })).status).toBe(200);
      expect((await read()).name).toBe('URLAUB');
    });

    it('logs neither names nor amounts', async () => {
      const logs = await captureLogs(async () => {
        await patch('editor', { name: 'Geheimziel', targetCents: 7_654_321 });
      });
      expect(logs).toContain('/api/goals/:id');
      expect(logs).not.toMatch(/geheimziel|7654321/i);
    });
  });

  describe('DELETE /api/goals/:id', () => {
    it('deletes the goal and nothing else; its name is free again', async () => {
      const other = await seedGoal(t.app, hid, account, { name: 'Auto' });
      const response = await call('editor', 'delete', id);
      expect(response.status).toBe(204);
      expect(response.body).toEqual({});
      expect((await t.storedGoals(hid)).map((goal) => goal.id)).toEqual([other]);
      expect(await t.stored(hid)).toHaveLength(1);

      expect((await call('editor', 'delete', id)).status).toBe(404);
      expect((await call('editor', 'patch', other, { name: 'Urlaub' })).status).toBe(200);
    });
  });

  it('goes with a dissolved household, and no others', async () => {
    const [gone, goneAccount] = [hid, account];
    await useHousehold();
    expect(await t.storedGoals(gone)).toHaveLength(1);
    expect((await t.send('admin', 'delete', `/households/${gone}`)).status).toBe(204);
    expect(await t.storedGoals(gone)).toEqual([]);
    expect((await t.stored(gone)).map((row) => row.id)).not.toContain(goneAccount);
    expect(await t.storedGoals(hid)).toHaveLength(1);
  });
});
