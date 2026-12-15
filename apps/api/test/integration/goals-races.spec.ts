import { ErrorCode, GOALS_PER_HOUSEHOLD, type GoalCreateRequest } from '@fintrack/shared';
import type { Response } from 'supertest';
import type { QueryRunner } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import type { Person } from './account-support.js';
import { GoalsTestApp } from './goal-support.js';
import { householdLock, whileLocked } from './locks.js';
import { seedAccount, seedGoal } from './support.js';

/**
 * Requests that arrive together (ADR 0011): a second connection holds the lock of the household, the
 * requests wait for it, something may change meanwhile, and then all of them go on.
 */
describe('savings goals under the household lock', () => {
  const t = new GoalsTestApp();
  let hid: string;
  let account: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    account = await seedAccount(t.app, hid);
  });

  const body = (name: string): GoalCreateRequest => ({
    id: uuidv7(t.clock.now()),
    name,
    icon: 'target',
    accountId: account,
    targetCents: 100,
  });
  const create = (person: Person, values: object) => () =>
    t.send(person, 'post', `/households/${hid}/goals`).send(values);
  const statuses = (responses: Response[]) => responses.map(({ status }) => status).sort();

  /** What can change while a write of the editor waits, and what the write answers then. */
  const CHANGES: [string, (runner: QueryRunner) => Promise<unknown>, number][] = [
    [
      'was removed',
      (runner) =>
        runner.query('DELETE FROM household_member WHERE household_id = $1 AND user_id = $2', [
          hid,
          t.users.editor.id,
        ]),
      404,
    ],
    [
      'may no longer edit',
      (runner) =>
        runner.query(
          'UPDATE household_member SET can_edit = false WHERE household_id = $1 AND user_id = $2',
          [hid, t.users.editor.id],
        ),
      403,
    ],
    [
      'can no longer see the goals',
      (runner) => runner.query('UPDATE household SET share_goals = false WHERE id = $1', [hid]),
      404,
    ],
  ];

  describe('POST /api/households/:hid/goals', () => {
    it('creates one goal for two identical requests', async () => {
      const sent = body('Urlaub');
      const responses = await whileLocked(t.dataSource, householdLock(hid), [
        create('editor', sent),
        create('editor', sent),
      ]);
      expect(statuses(responses)).toEqual([200, 201]);
      expect(responses[0]!.body).toEqual(responses[1]!.body);
      expect(await t.storedGoals(hid)).toHaveLength(1);
    });

    it('gives a name to one of two requests', async () => {
      const responses = await whileLocked(t.dataSource, householdLock(hid), [
        create('editor', body('Urlaub')),
        create('admin', body('urlaub')),
      ]);
      expect(statuses(responses)).toEqual([201, 400]);
      expect(responses.find(({ status }) => status === 400)!.body).toMatchObject({
        errors: { name: { code: 'GOAL_NAME_TAKEN' } },
      });
      expect(await t.storedGoals(hid)).toHaveLength(1);
    });

    it('gives an id to the household that stored it first', async () => {
      const other = await t.household();
      const otherAccount = await seedAccount(t.app, other);
      const sent = body('Urlaub');
      // The other household has written the id and not committed yet. No household lock is in the
      // way, so the request waits for the primary key.
      const [response] = await whileLocked(
        t.dataSource,
        [
          `INSERT INTO goal (id, household_id, account_id, name, icon, target_cents, repeat_rule, created_at)
           VALUES ($1, $2, $3, 'Auto', 'car', 1, '{"type": "none"}', now())`,
          [sent.id, other, otherAccount],
        ],
        [create('editor', sent)],
      );
      expect(response!.status).toBe(409);
      expect(response!.body).toMatchObject({ code: ErrorCode.ID_CONFLICT });
      expect(await t.storedGoals(hid)).toEqual([]);
      expect(await t.storedGoals(other)).toHaveLength(1);
    });

    it('gives the 100th place to one of two requests', async () => {
      for (let i = 1; i < GOALS_PER_HOUSEHOLD; i++) await seedGoal(t.app, hid, account);
      const responses = await whileLocked(t.dataSource, householdLock(hid), [
        create('editor', body('Eins')),
        create('admin', body('Zwei')),
      ]);
      expect(statuses(responses)).toEqual([201, 409]);
      expect(await t.storedGoals(hid)).toHaveLength(100);
    });

    it.each(CHANGES)(
      'creates nothing if the member %s while the request waited',
      async (_, change, status) => {
        const [response] = await whileLocked(
          t.dataSource,
          householdLock(hid),
          [create('editor', body('Urlaub'))],
          change,
        );
        expect(response!.status).toBe(status);
        expect(await t.storedGoals(hid)).toEqual([]);
      },
    );

    it('creates nothing if the accounts were hidden while the request waited', async () => {
      const [response] = await whileLocked(
        t.dataSource,
        householdLock(hid),
        [create('editor', body('Urlaub'))],
        (runner) =>
          runner.query('UPDATE household SET share_balances = false WHERE id = $1', [hid]),
      );
      expect(response!.status).toBe(400);
      expect(response!.body).toMatchObject({ errors: { accountId: { code: 'ACCOUNT_UNKNOWN' } } });
      expect(await t.storedGoals(hid)).toEqual([]);
    });
  });

  describe.each<['patch' | 'delete', object | undefined]>([
    ['patch', { name: 'Neu' }],
    ['delete', undefined],
  ])('%s /api/goals/:id', (method, values) => {
    let id: string;
    beforeEach(async () => {
      id = await seedGoal(t.app, hid, account, { name: 'Urlaub' });
    });
    const change = () => t.send('editor', method, `/goals/${id}`).send(values);

    it.each(CHANGES)(
      'changes nothing if the member %s while the request waited',
      async (_, during, status) => {
        const before = await t.storedGoals(hid);
        const [response] = await whileLocked(t.dataSource, householdLock(hid), [change], during);
        expect(response!.status).toBe(status);
        expect(await t.storedGoals(hid)).toEqual(before);
      },
    );

    it('answers 404 if the goal was deleted while the request waited', async () => {
      const [response] = await whileLocked(t.dataSource, householdLock(hid), [change], (runner) =>
        runner.query('DELETE FROM goal WHERE household_id = $1 AND id = $2', [hid, id]),
      );
      expect(response!.status).toBe(404);
      expect(response!.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
    });
  });

  it('does not move a goal if the accounts were hidden while the edit waited', async () => {
    const id = await seedGoal(t.app, hid, account);
    const other = await seedAccount(t.app, hid);
    const [response] = await whileLocked(
      t.dataSource,
      householdLock(hid),
      [() => t.send('editor', 'patch', `/goals/${id}`).send({ accountId: other })],
      (runner) => runner.query('UPDATE household SET share_balances = false WHERE id = $1', [hid]),
    );
    expect(response!.status).toBe(400);
    expect((await t.storedGoals(hid))[0]!.accountId).toBe(account);
  });

  it('gives a name to one of two edits', async () => {
    const ids = [await seedGoal(t.app, hid, account), await seedGoal(t.app, hid, account)];
    const responses = await whileLocked(
      t.dataSource,
      householdLock(hid),
      ids.map((id) => () => t.send('admin', 'patch', `/goals/${id}`).send({ name: 'Eins' })),
    );
    expect(statuses(responses)).toEqual([200, 400]);
  });
});
