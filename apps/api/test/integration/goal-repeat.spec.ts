import {
  ErrorCode,
  GOALS_PER_HOUSEHOLD,
  type GoalCreateRequest,
  type RepeatRule,
} from '@fintrack/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import type { Person } from './account-support.js';
import { GoalsTestApp } from './goal-support.js';
import { seedAccount, seedBooking, seedGoal } from './support.js';

describe('POST /api/households/:hid/goals with a known id (ADR 0017)', () => {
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
    dueDate: '2027-06-30',
    repeatRule: { type: 'custom', every: 2, unit: 'year' },
    ...values,
  });
  const create = (person: Person, values: object, householdId = hid) =>
    t.send(person, 'post', `/households/${householdId}/goals`).send(values);
  const hideAccounts = () =>
    t.dataSource.query('UPDATE household SET share_balances = false WHERE id = $1', [hid]);

  it('answers a repeated request with the stored goal', async () => {
    const sent = body();
    const first = await create('editor', sent);
    expect(first.status).toBe(201);
    t.clock.advance(1000);
    for (const same of [
      sent,
      { ...sent, name: ' Urlaub ', accountId: account.toUpperCase() },
      { ...sent, repeatRule: { unit: 'year', every: 2, type: 'custom' } },
    ]) {
      const again = await create('editor', same);
      expect(again.status).toBe(200);
      expect(again.body).toEqual(first.body);
    }
    expect(await t.storedGoals(hid)).toHaveLength(1);
  });

  it('answers a repeated request with the saved amount as it is now', async () => {
    const sent = body();
    await create('editor', sent);
    await seedBooking(t.app, hid, sent.id, { amountCents: 300 });
    expect((await create('editor', sent)).body).toMatchObject({ savedCents: 300, cycleNo: 1 });
  });

  it('takes a missing date and repeat rule for the ones it stored', async () => {
    const sent = body({ dueDate: undefined, repeatRule: undefined });
    await create('editor', sent);
    const again = await create('editor', { ...sent, dueDate: null, repeatRule: { type: 'none' } });
    expect(again.status).toBe(200);
  });

  it.each<[string, Person, object]>([
    ['another name', 'editor', { name: 'Anders' }],
    ['another icon', 'editor', { icon: 'car' }],
    ['another target', 'editor', { targetCents: 1 }],
    ['another due date', 'editor', { dueDate: '2027-07-01' }],
    ['no due date', 'editor', { dueDate: null }],
    ['another repeat rule', 'editor', { repeatRule: { type: 'yearly' } satisfies RepeatRule }],
    ['another user', 'admin', {}],
  ])('refuses to reuse an id with %s', async (_, person, values) => {
    const sent = body();
    await create('editor', sent);
    const before = await t.storedGoals(hid);
    const response = await create(person, { ...sent, ...values });
    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      type: 'about:blank',
      title: 'Conflict',
      status: 409,
      code: ErrorCode.ID_CONFLICT,
      params: {},
    });
    expect(await t.storedGoals(hid)).toEqual(before);
  });

  it('refuses to reuse an id with another account', async () => {
    const sent = body();
    await create('editor', sent);
    const response = await create('editor', { ...sent, accountId: await seedAccount(t.app, hid) });
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ code: ErrorCode.ID_CONFLICT });
  });

  it('refuses an id of another household with the same answer', async () => {
    const { householdId } = t.users.stranger;
    const foreign = await seedGoal(t.app, householdId, await seedAccount(t.app, householdId));
    const response = await create('editor', body({ id: foreign }));
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ code: ErrorCode.ID_CONFLICT, params: {} });
    expect(await t.storedGoals(hid)).toEqual([]);
  });

  describe('after the accounts were hidden from the user', () => {
    it('recognises the repeated request, but not from which account', async () => {
      const sent = body();
      await create('editor', sent);
      const other = await seedAccount(t.app, hid);
      await hideAccounts();
      // The same answer for every account: it must not tell where the goal is kept now.
      for (const accountId of [account, other]) {
        const again = await create('editor', { ...sent, accountId });
        expect(again.status).toBe(200);
        expect(again.body).toMatchObject({ id: sent.id, accountId: null });
        expect(again.text).not.toContain(accountId);
      }
      expect(await t.storedGoals(hid)).toMatchObject([{ accountId: account }]);
    });

    it('still refuses other values, another user and a new goal', async () => {
      const sent = body();
      await create('admin', sent);
      const own = body({ name: 'Auto' });
      await create('editor', own);
      await hideAccounts();
      expect((await create('editor', sent)).status).toBe(409);
      expect((await create('editor', { ...own, targetCents: 1 })).status).toBe(409);
      const fresh = await create('editor', body({ name: 'Neu' }));
      expect(fresh.status).toBe(400);
      expect(fresh.body).toMatchObject({ errors: { accountId: { code: 'ACCOUNT_UNKNOWN' } } });
      expect(await t.storedGoals(hid)).toHaveLength(2);
    });
  });

  it('stops at 100 goals', async () => {
    const sent = body({ name: 'Nummer 100' });
    for (let i = 1; i < GOALS_PER_HOUSEHOLD; i++) await seedGoal(t.app, hid, account);
    expect((await create('editor', sent)).status).toBe(201);
    const response = await create('editor', body({ name: 'Nummer 101' }));
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({
      code: ErrorCode.GOAL_LIMIT_REACHED,
      params: { limit: 100 },
    });
    expect((await create('editor', sent)).status).toBe(200);
    expect(await t.storedGoals(hid)).toHaveLength(100);
  });
});
