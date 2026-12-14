import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import type { Person } from './account-support.js';
import { GoalsTestApp, fieldCodes } from './goal-support.js';
import { householdLock, whileLocked } from './locks.js';
import { seedAccount, seedGoal } from './support.js';

describe('an account and the savings goals that use it (S07)', () => {
  const t = new GoalsTestApp();
  let hid: string;
  let account: string;

  /** Another household with one account of the viewer, as the current one. */
  const useHousehold = async (sharing: { goals?: boolean; balances?: boolean } = {}) => {
    hid = await t.household(sharing);
    account = await seedAccount(t.app, hid, { ownerId: t.users.viewer.id });
  };

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(() => useHousehold());

  const newId = () => uuidv7(t.clock.now());
  const list = (person: Person, id: string) => t.send(person, 'get', `/accounts/${id}/goals`);
  const remove = (person: Person) => t.send(person, 'delete', `/accounts/${account}`);

  describe('GET /api/accounts/:id/goals', () => {
    it('lists the goals of this account only, in the order of the list of goals', async () => {
      const later = await seedGoal(t.app, hid, account, { name: 'A', dueDate: '2027-02-01' });
      const none = await seedGoal(t.app, hid, account, { name: 'B' });
      const soon = await seedGoal(t.app, hid, account, { name: 'C', dueDate: '2027-01-01' });
      await seedGoal(t.app, hid, await seedAccount(t.app, hid), { dueDate: '2026-12-24' });

      const response = await list('viewer', account);
      expect(response.status).toBe(200);
      expect((response.body as { id: string }[]).map((goal) => goal.id)).toEqual([
        soon,
        later,
        none,
      ]);
      expect((response.body as object[])[0]).toEqual(
        (await t.send('viewer', 'get', `/goals/${soon}`)).body,
      );
      expect((response.body as object[])[0]).toMatchObject({ accountId: account });
    });

    it('is empty for an account without goals', async () => {
      const response = await list('admin', account);
      expect(response.status).toBe(200);
      expect(response.body).toEqual([]);
    });

    it.each<[Person, boolean, boolean, number]>([
      ['admin', true, true, 200],
      ['admin', false, false, 200],
      ['editor', true, true, 200],
      ['editor', false, true, 404],
      ['editor', true, false, 404],
      ['viewer', true, true, 200],
      ['viewer', false, true, 404],
      ['viewer', true, false, 404],
      ['stranger', true, true, 404],
    ])(
      'answers %s with shared goals %s and balances %s: %i',
      async (person, goals, balances, status) => {
        await useHousehold({ goals, balances });
        await seedGoal(t.app, hid, account);
        expect((await list(person, account)).status).toBe(status);
      },
    );

    it('answers 404 for a missing and a malformed id, and needs a session', async () => {
      for (const id of [randomUUID(), 'not-a-uuid']) {
        const response = await list('admin', id);
        expect(response.status).toBe(404);
        expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
      }
      expect((await request(t.server).get(`/api/accounts/${account}/goals`)).status).toBe(401);
    });
  });

  describe('DELETE /api/accounts/:id', () => {
    it.each<[Person, boolean]>([
      ['admin', true],
      ['viewer', true],
      // The owner may not see the goals, and the answer tells nothing about them.
      ['viewer', false],
    ])('refuses %s, with shared goals %s, while goals use it', async (person, goals) => {
      await useHousehold({ goals });
      const id = await seedGoal(t.app, hid, account, { name: 'Geheimziel' });
      const response = await remove(person);
      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        code: ErrorCode.ACCOUNT_HAS_GOALS,
        params: {},
      });
      expect(await t.stored(hid)).toHaveLength(1);

      const other = await seedAccount(t.app, hid);
      await t.send('admin', 'patch', `/goals/${id}`).send({ accountId: other });
      expect((await remove(person)).status).toBe(204);
      expect(await t.storedGoals(hid)).toMatchObject([{ id, accountId: other }]);
    });

    it('checks the permission first', async () => {
      await seedGoal(t.app, hid, account);
      expect((await remove('editor')).status).toBe(403);
      expect((await remove('stranger')).status).toBe(404);
    });

    it('does not mind goals of other accounts', async () => {
      await seedGoal(t.app, hid, await seedAccount(t.app, hid));
      expect((await remove('viewer')).status).toBe(204);
    });
  });

  /** Both sides take the lock of the household first, so one of them sees what the other did. */
  describe('together with a change of its goals', () => {
    const create = () =>
      t.send('editor', 'post', `/households/${hid}/goals`).send({
        id: newId(),
        name: 'Urlaub',
        icon: 'plane',
        accountId: account,
        targetCents: 100,
      });
    const deleteAccount = (runner: { query(sql: string, values: unknown[]): Promise<unknown> }) =>
      runner.query('DELETE FROM account WHERE household_id = $1 AND id = $2', [hid, account]);

    it('stays if a goal was added while the deletion waited', async () => {
      const [response] = await whileLocked(
        t.dataSource,
        householdLock(hid),
        [() => remove('viewer')],
        (runner) =>
          runner.query(
            `INSERT INTO goal (id, household_id, account_id, name, icon, target_cents, repeat_rule, created_at)
             VALUES ($1, $2, $3, 'Urlaub', 'plane', 1, '{"type": "none"}', now())`,
            [newId(), hid, account],
          ),
      );
      expect(response!.status).toBe(409);
      expect(response!.body).toMatchObject({ code: ErrorCode.ACCOUNT_HAS_GOALS });
      expect(await t.stored(hid)).toHaveLength(1);
    });

    it('gets no goal if it was deleted while the request waited', async () => {
      const [response] = await whileLocked(
        t.dataSource,
        householdLock(hid),
        [create],
        deleteAccount,
      );
      expect(response!.status).toBe(400);
      expect(fieldCodes(response!)).toEqual({ accountId: 'ACCOUNT_UNKNOWN' });
      expect(await t.storedGoals(hid)).toEqual([]);
    });

    it('gets no goal of another account if it was deleted while the edit waited', async () => {
      const other = await seedAccount(t.app, hid);
      const id = await seedGoal(t.app, hid, other);
      const [response] = await whileLocked(
        t.dataSource,
        householdLock(hid),
        [() => t.send('editor', 'patch', `/goals/${id}`).send({ accountId: account })],
        deleteAccount,
      );
      expect(response!.status).toBe(400);
      expect(await t.storedGoals(hid)).toMatchObject([{ accountId: other }]);
    });

    it('is deleted or gets the goal when both requests arrive together', async () => {
      const [created, deleted] = await whileLocked(t.dataSource, householdLock(hid), [
        create,
        () => remove('viewer'),
      ]);
      const kept = created!.status === 201;
      expect([created!.status, deleted!.status]).toEqual(kept ? [201, 409] : [400, 204]);
      expect(await t.stored(hid)).toHaveLength(kept ? 1 : 0);
      expect(await t.storedGoals(hid)).toHaveLength(kept ? 1 : 0);
    });
  });
});
