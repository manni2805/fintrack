import { ACCOUNTS_PER_HOUSEHOLD, type AccountCreateRequest, ErrorCode } from '@fintrack/shared';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import { AccountsTestApp, type Person } from './account-support.js';
import { householdLock, whileLocked } from './locks.js';
import { seedAccount } from './support.js';

/**
 * Requests that arrive together (ADR 0011): a second connection holds the lock of the household, the
 * requests wait for it, something may change meanwhile, and then all of them go on.
 */
describe('accounts under the household lock', () => {
  const t = new AccountsTestApp();
  let hid: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
  });

  const body = (name: string): AccountCreateRequest => ({
    id: uuidv7(t.clock.now()),
    name,
    type: 'checking',
  });
  const create =
    (person: Person, values: object, householdId = hid) =>
    () =>
      t.send(person, 'post', `/households/${householdId}/accounts`).send(values);
  const statuses = (responses: Response[]) => responses.map(({ status }) => status).sort();
  const removeMember =
    (person: Person) => (runner: { query(sql: string, values: unknown[]): Promise<unknown> }) =>
      runner.query('DELETE FROM household_member WHERE household_id = $1 AND user_id = $2', [
        hid,
        t.users[person].id,
      ]);

  it('creates one account for two identical requests', async () => {
    const sent = body('Girokonto');
    const responses = await whileLocked(t.dataSource, householdLock(hid), [
      create('editor', sent),
      create('editor', sent),
    ]);
    expect(statuses(responses)).toEqual([200, 201]);
    expect(responses[0]!.body).toEqual(responses[1]!.body);
    expect(await t.stored(hid)).toHaveLength(1);
  });

  it('gives a name to one of two requests', async () => {
    const responses = await whileLocked(t.dataSource, householdLock(hid), [
      create('editor', body('Girokonto')),
      create('admin', body('girokonto')),
    ]);
    expect(statuses(responses)).toEqual([201, 400]);
    expect(responses.find(({ status }) => status === 400)!.body).toMatchObject({
      errors: { name: { code: 'ACCOUNT_NAME_TAKEN' } },
    });
    expect(await t.stored(hid)).toHaveLength(1);
  });

  it('gives an id to the household that stored it first', async () => {
    const other = await t.household();
    const { id } = body('');
    // The other household has written the id and not committed yet. No household lock is in the way,
    // so the request waits for the primary key.
    const [response] = await whileLocked(
      t.dataSource,
      [
        `INSERT INTO account (id, household_id, name, type, balance_cents, balance_updated_at, created_at)
         VALUES ($1, $2, 'Girokonto', 'checking', 0, now(), now())`,
        [id, other],
      ],
      [create('editor', { ...body('Girokonto'), id })],
    );
    expect(response!.status).toBe(409);
    expect(response!.body).toMatchObject({ code: ErrorCode.ID_CONFLICT });
    expect(await t.stored(hid)).toEqual([]);
    expect(await t.stored(other)).toHaveLength(1);
  });

  it('gives the 100th place to one of two requests', async () => {
    for (let i = 1; i < ACCOUNTS_PER_HOUSEHOLD; i++) await seedAccount(t.app, hid);
    const responses = await whileLocked(t.dataSource, householdLock(hid), [
      create('editor', body('Eins')),
      create('admin', body('Zwei')),
    ]);
    expect(statuses(responses)).toEqual([201, 409]);
    expect(await t.stored(hid)).toHaveLength(100);
  });

  it('creates nothing for a member who was removed while the request waited', async () => {
    const [response] = await whileLocked(
      t.dataSource,
      householdLock(hid),
      [create('editor', body('Girokonto'))],
      removeMember('editor'),
    );
    expect(response!.status).toBe(404);
    expect(await t.stored(hid)).toEqual([]);
  });

  describe.each<['patch' | 'put' | 'post' | 'delete', string, object | undefined]>([
    ['patch', '', { name: 'Neu' }],
    ['put', '/balance', { balanceCents: 100 }],
    ['post', '/attention/ignore', undefined],
    ['delete', '', undefined],
  ])('%s /api/accounts/:id%s', (method, suffix, values) => {
    let id: string;
    beforeEach(async () => {
      id = await seedAccount(t.app, hid, { ownerId: t.users.editor.id, name: 'Girokonto' });
    });
    const change = (person: Person) => () =>
      t.send(person, method, `/accounts/${id}${suffix}`).send(values);

    it('answers 404 to a member who was removed while the request waited', async () => {
      const before = await t.stored(hid);
      const [response] = await whileLocked(
        t.dataSource,
        householdLock(hid),
        [change('editor')],
        removeMember('editor'),
      );
      expect(response!.status).toBe(404);
      expect(await t.stored(hid)).toEqual(before);
    });

    it('answers 404 if the account was deleted while the request waited', async () => {
      const [response] = await whileLocked(
        t.dataSource,
        householdLock(hid),
        [change('editor')],
        (runner) =>
          runner.query('DELETE FROM account WHERE household_id = $1 AND id = $2', [hid, id]),
      );
      expect(response!.status).toBe(404);
      expect(response!.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
    });
  });

  it('answers 403 to an owner who lost the account while the edit waited', async () => {
    const id = await seedAccount(t.app, hid, { ownerId: t.users.viewer.id, name: 'Girokonto' });
    const [response] = await whileLocked(
      t.dataSource,
      householdLock(hid),
      [() => t.send('viewer', 'patch', `/accounts/${id}`).send({ name: 'Neu' })],
      (runner) => runner.query('UPDATE account SET owner_id = NULL WHERE household_id = $1', [hid]),
    );
    expect(response!.status).toBe(403);
    expect((await t.stored(hid))[0]!.name).toBe('Girokonto');
  });

  it('gives a name to one of two edits', async () => {
    const ids = [await seedAccount(t.app, hid), await seedAccount(t.app, hid)];
    const responses = await whileLocked(
      t.dataSource,
      householdLock(hid),
      ids.map((id) => () => t.send('admin', 'patch', `/accounts/${id}`).send({ name: 'Eins' })),
    );
    expect(statuses(responses)).toEqual([200, 400]);
  });
});
