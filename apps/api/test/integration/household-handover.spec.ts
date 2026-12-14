import type { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { lockHousehold } from '../../src/households/access/household-access.js';
import { MembershipEnding } from '../../src/households/membership-ending.service.js';
import {
  type SeededMember,
  type SeededUser,
  createTestApp,
  createTestDatabase,
  seedAccount,
  seedHousehold,
  seedUser,
  testConfig,
} from './support.js';

/** What happens to a shared household when the account of a member is deleted (B26, ADR 0011). */
describe('ending the membership of a deleted account', () => {
  let app: NestExpressApplication;
  let dataSource: DataSource;
  let goes: SeededUser;
  let second: SeededUser;
  let third: SeededUser;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()));
    dataSource = app.get(DataSource);
    goes = await seedUser(app, { email: 'goes@example.org' });
    second = await seedUser(app, { email: 'second@example.org' });
    third = await seedUser(app, { email: 'third@example.org' });
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await dataSource.query('DELETE FROM audit_event');
  });

  const end = (householdId: string) =>
    dataSource.transaction(async (manager) => {
      await lockHousehold(manager, householdId);
      await app.get(MembershipEnding).endForDeletedAccount(manager, householdId, goes.id);
    });

  /** The members left, in joining order, as `[user id, role, can_edit]`. */
  const members = async (householdId: string) =>
    (
      (await dataSource.query(
        `SELECT user_id, role, can_edit FROM household_member
          WHERE household_id = $1 ORDER BY joined_at, user_id`,
        [householdId],
      )) as { user_id: string; role: string; can_edit: boolean }[]
    ).map((row) => [row.user_id, row.role, row.can_edit]);

  const events = (householdId: string) =>
    dataSource.query(
      `SELECT action, actor_user_id, target_type, target_id, meta FROM audit_event
        WHERE household_id = $1 ORDER BY action`,
      [householdId],
    );
  const left = (householdDeleted = false) => ({
    action: 'household.member.left',
    actor_user_id: null,
    target_type: 'app_user',
    target_id: goes.id,
    meta: { householdDeleted, reason: 'accountDeleted' },
  });
  const promoted = (user: SeededUser) => ({
    action: 'household.member.updated',
    actor_user_id: null,
    target_type: 'app_user',
    target_id: user.id,
    meta: { role: 'admin', reason: 'accountDeleted' },
  });

  it.each([
    ['a member', { role: 'member' }, { role: 'admin' }],
    ['one of two admins', { role: 'admin' }, { role: 'admin' }],
  ] as [string, Partial<SeededMember>, Partial<SeededMember>][])(
    'only ends the membership of %s',
    async (_, own, others) => {
      const hid = await seedHousehold(app, {
        members: [
          { userId: third.id },
          { userId: goes.id, ...own },
          { userId: second.id, ...others },
        ],
      });
      const owned = await seedAccount(app, hid, { ownerId: goes.id });
      await end(hid);
      expect(await members(hid)).toEqual([
        [third.id, 'member', false],
        [second.id, 'admin', false],
      ]);
      // The same clean-up as leaving.
      expect(await dataSource.query('SELECT owner_id FROM account WHERE id = $1', [owned])).toEqual(
        [{ owner_id: null }],
      );
      expect(await events(hid)).toEqual([left()]);
    },
  );

  it('makes the longest-standing other member the admin when the only one goes', async () => {
    const hid = await seedHousehold(app, {
      members: [{ userId: third.id }, { userId: goes.id, role: 'admin' }, { userId: second.id }],
    });
    await end(hid);
    // `can_edit` stays as it was, as when an admin promotes a member (B22).
    expect(await members(hid)).toEqual([
      [third.id, 'admin', false],
      [second.id, 'member', false],
    ]);
    expect(await events(hid)).toEqual([left(), promoted(third)]);
  });

  it('decides by the user id between two who joined at the same time', async () => {
    const hid = await seedHousehold(app, {
      members: [{ userId: goes.id, role: 'admin' }, { userId: second.id }, { userId: third.id }],
    });
    await dataSource.query(
      'UPDATE household_member SET joined_at = now() WHERE household_id = $1',
      [hid],
    );
    const [heir, rest] = [second.id, third.id].sort();
    await end(hid);
    expect(await members(hid)).toEqual([
      [heir, 'admin', false],
      [rest, 'member', false],
    ]);
  });

  it('deletes the household with its last member', async () => {
    const hid = await seedHousehold(app, { members: [{ userId: goes.id, role: 'admin' }] });
    const owned = await seedAccount(app, hid, { ownerId: goes.id });
    await end(hid);
    expect(await dataSource.query('SELECT id FROM household WHERE id = $1', [hid])).toEqual([]);
    expect(await dataSource.query('SELECT id FROM account WHERE id = $1', [owned])).toEqual([]);
    expect(await events(hid)).toEqual([left(true)]);
  });
});
