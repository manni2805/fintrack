import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HouseholdAccess, lockHousehold } from '../../src/households/access/household-access.js';
import { MembershipEnding } from '../../src/households/membership-ending.service.js';
import {
  type BrowserSession,
  type SeededMember,
  type SeededUser,
  createTestApp,
  createTestDatabase,
  seedHousehold,
  seedUser,
  setDeactivated,
  signIn,
  testConfig,
  withSession,
} from './support.js';

/** Only somebody who can sign in can look after a household (ADR 0011, ADR 0030). */
describe('households and deactivated managers', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let anna: SeededUser;
  let bernd: SeededUser;
  let carla: SeededUser;
  let session: BrowserSession;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()));
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    anna = await seedUser(app, { email: 'anna@example.org' });
    bernd = await seedUser(app, { email: 'bernd@example.org' });
    carla = await seedUser(app, { email: 'carla@example.org' });
    session = await signIn(server, anna, '198.51.100.1');
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await dataSource.query('UPDATE app_user SET deactivated_at = NULL');
    await dataSource.query('DELETE FROM audit_event');
    await dataSource.query('DELETE FROM notification');
  });

  /** A household whose members joined in the order given, each with `admin` or `member`. */
  const household = (...members: [SeededUser, SeededMember['role']][]) =>
    seedHousehold(app, { members: members.map(([{ id }, role]) => ({ userId: id, role })) });
  const managers = async (householdId: string) =>
    (
      (await dataSource.query(
        `SELECT user_id FROM household_member WHERE household_id = $1 AND role = 'admin'`,
        [householdId],
      )) as { user_id: string }[]
    )
      .map(({ user_id }) => user_id)
      .sort();
  const ids = (...users: SeededUser[]) => users.map(({ id }) => id).sort();
  const promotions = () =>
    dataSource.query(
      `SELECT household_id, actor_user_id, target_id, meta FROM audit_event
        WHERE action = 'household.member.updated'`,
    );
  const told = () =>
    dataSource.query('SELECT user_id, household_id, params FROM notification ORDER BY user_id');

  const deactivateIn = (householdId: string, user: SeededUser) =>
    dataSource.transaction(async (manager) => {
      await lockHousehold(manager, householdId);
      await manager.query('UPDATE app_user SET deactivated_at = now() WHERE id = $1', [user.id]);
      await app
        .get(MembershipEnding)
        .handOverForDeactivated(manager, householdId, user.id, anna.id);
    });
  const deleteIn = (householdId: string, user: SeededUser) =>
    dataSource.transaction(async (manager) => {
      await lockHousehold(manager, householdId);
      await app.get(MembershipEnding).endForDeletedAccount(manager, householdId, user.id);
    });

  describe('when a manager is deactivated', () => {
    it('makes the longest-standing active member a manager as well', async () => {
      const dora = await seedUser(app, { email: 'dora@example.org' });
      const hid = await household(
        [carla, 'member'],
        [bernd, 'admin'],
        [anna, 'member'],
        [dora, 'member'],
      );
      await setDeactivated(dataSource, carla.id);
      await deactivateIn(hid, bernd);
      expect(await managers(hid)).toEqual(ids(anna, bernd));
      expect(await promotions()).toEqual([
        {
          household_id: hid,
          actor_user_id: null,
          target_id: anna.id,
          meta: { role: 'admin', reason: 'accountDeactivated' },
        },
      ]);
      // Told as when the account of a manager is deleted, and without a word about the reason.
      const notifications = (await told()) as { user_id: string; params: unknown }[];
      expect(notifications.map(({ user_id }) => user_id)).toEqual(ids(anna, carla, dora));
      expect(notifications[0]?.params).toMatchObject({ change: 'role', role: 'admin' });
      expect(JSON.stringify(notifications)).not.toMatch(/deactivated|Deactivated/);
    });

    it.each([
      ['another active manager remains', 'admin', 'admin', 'member'],
      ['the person is no manager', 'member', 'admin', 'member'],
    ] as const)('changes nothing if %s', async (_, own, second, third) => {
      const hid = await household([bernd, own], [anna, second], [carla, third]);
      const before = await managers(hid);
      await deactivateIn(hid, bernd);
      expect(await managers(hid)).toEqual(before);
      expect(await promotions()).toEqual([]);
      expect(await told()).toEqual([]);
    });

    it('changes nothing if nobody else is active', async () => {
      const hid = await household([bernd, 'admin'], [carla, 'member']);
      await setDeactivated(dataSource, carla.id);
      await deactivateIn(hid, bernd);
      expect(await managers(hid)).toEqual([bernd.id]);
      expect(await promotions()).toEqual([]);
    });
  });

  describe('when the account of a manager is deleted', () => {
    it('passes a deactivated member over', async () => {
      const hid = await household([carla, 'member'], [bernd, 'admin'], [anna, 'member']);
      await setDeactivated(dataSource, carla.id);
      await deleteIn(hid, bernd);
      expect(await managers(hid)).toEqual([anna.id]);
    });

    it('does not count a deactivated manager', async () => {
      const hid = await household([carla, 'admin'], [bernd, 'admin'], [anna, 'member']);
      await setDeactivated(dataSource, carla.id);
      await deleteIn(hid, bernd);
      expect(await managers(hid)).toEqual(ids(anna, carla));
    });

    it('takes a deactivated member if there is no other, and no second manager', async () => {
      const hid = await household([carla, 'member'], [bernd, 'admin']);
      await setDeactivated(dataSource, carla.id);
      await deleteIn(hid, bernd);
      expect(await managers(hid)).toEqual([carla.id]);

      // Everybody left is deactivated, and one of them is a manager already.
      const withManager = await household([anna, 'member'], [carla, 'admin'], [bernd, 'admin']);
      await setDeactivated(dataSource, anna.id);
      await deleteIn(withManager, bernd);
      expect(await managers(withManager)).toEqual([carla.id]);
    });
  });

  it('hides a household from a member who is deactivated, whatever session there is', async () => {
    const hid = await household([anna, 'member'], [bernd, 'admin']);
    const access = app.get(HouseholdAccess);
    expect(await access.membership(anna.id, hid)).toMatchObject({ role: 'member' });
    await setDeactivated(dataSource, anna.id);
    expect(await access.membership(anna.id, hid)).toBeNull();
  });

  describe('the last active manager', () => {
    const demote = (householdId: string, user: SeededUser) =>
      request(server)
        .patch(`/api/households/${householdId}/members/${user.id}`)
        .set(withSession(session))
        .send({ role: 'member' });
    const remove = (householdId: string, user: SeededUser) =>
      request(server)
        .delete(`/api/households/${householdId}/members/${user.id}`)
        .set(withSession(session));
    const leave = (householdId: string) =>
      request(server).post(`/api/households/${householdId}/leave`).set(withSession(session));

    it('can neither leave nor give the role up, whatever deactivated managers there are', async () => {
      const hid = await household([anna, 'admin'], [bernd, 'admin'], [carla, 'member']);
      await setDeactivated(dataSource, bernd.id);
      for (const response of [await leave(hid), await demote(hid, anna)]) {
        expect(response.status).toBe(409);
        expect(response.body).toMatchObject({ code: ErrorCode.LAST_ADMIN });
      }
      expect(await managers(hid)).toEqual(ids(anna, bernd));
      await setDeactivated(dataSource, bernd.id, false);
      expect((await leave(hid)).status).toBe(204);
    });

    it('can demote and remove a deactivated manager', async () => {
      const hid = await household([anna, 'admin'], [bernd, 'admin'], [carla, 'admin']);
      await setDeactivated(dataSource, bernd.id);
      await setDeactivated(dataSource, carla.id);
      expect((await demote(hid, bernd)).status).toBe(200);
      expect((await remove(hid, carla)).status).toBe(204);
      expect(await managers(hid)).toEqual([anna.id]);
    });
  });
});
