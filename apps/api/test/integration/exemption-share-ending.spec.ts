import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AccountRemoval } from '../../src/account/account-removal.service.js';
import { ExemptionTestApp } from './exemption-support.js';
import { type RowLock, householdLock, lockWaitStarted, whileLocked } from './locks.js';
import { auditEvents, seedHousehold, seedUser } from './support.js';

/**
 * A share lasts as long as the membership of the managing user in the household it leads into (ADR
 * 0011, exception).
 */
describe('the end of exemption shares', () => {
  const t = new ExemptionTestApp();
  let holderId: string;
  /** The stranger is the admin, the manager and the member are plain members. */
  let household: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    holderId = await t.holderOf(await t.createYear());
    household = await seedHousehold(t.app, {
      members: [
        { userId: t.users.stranger.id, role: 'admin' },
        { userId: t.users.manager.id },
        { userId: t.users.member.id },
      ],
    });
  });
  afterEach(async () => {
    await t.clearExemption();
    await t.dataSource.query('DELETE FROM household WHERE id = $1', [household]);
  });

  const leave = (user: 'manager' | 'member' | 'stranger' = 'manager') =>
    t.send(user, 'post', `/households/${household}/leave`);
  const insertShare = (holder: string, sharedBy: string | null = null) =>
    t.dataSource.query(
      `INSERT INTO exemption_share (household_id, holder_id, shared_by, created_at)
       VALUES ($1, $2, $3, $4)`,
      [household, holder, sharedBy, t.clock.now()],
    );
  /** The events of shares that ended in this household. */
  const unshared = async () =>
    (await auditEvents(t.app, 'exemption.unshared')).filter(
      ({ household_id }) => household_id === household,
    );
  const shared = async () => (await t.storedShares()).map(([hid, holder]) => [hid, holder]);

  it('ends the shares of a member who leaves, only theirs and only there', async () => {
    const ofMember = await t.holderOf(await t.createYear('member'));
    await insertShare(ofMember, t.users.member.id);
    t.clock.advance(1);
    await t.share(holderId, household);
    t.clock.advance(1);
    await t.share(holderId, t.sharedHouseholdId);
    expect((await leave()).status).toBe(204);
    expect(await shared()).toEqual([
      [household, ofMember],
      [t.sharedHouseholdId, holderId],
    ]);
  });

  it('ends the shares of a member who is removed, also when nobody is named as the sharer', async () => {
    const ofMember = await t.holderOf(await t.createYear('member'));
    await insertShare(ofMember, t.users.member.id);
    await insertShare(holderId, null);
    const response = await t.send(
      'stranger',
      'delete',
      `/households/${household}/members/${t.users.manager.id}`,
    );
    expect(response.status).toBe(204);
    expect(await shared()).toEqual([[household, ofMember]]);
  });

  it('records each ended share once, with who caused it and why', async () => {
    const ofMember = await t.holderOf(await t.createYear('member'));
    await insertShare(ofMember, t.users.member.id);
    await t.share(holderId, household);
    const event = (actor: string, holder: string, reason: string) => ({
      actor_user_id: actor,
      household_id: household,
      target_type: 'exemption_holder',
      target_id: holder,
      meta: { reason },
    });
    const left = event(t.users.manager.id, holderId, 'memberLeft');
    await leave();
    expect(await unshared()).toEqual([left]);
    await t.send('stranger', 'delete', `/households/${household}/members/${t.users.member.id}`);
    const events = await unshared();
    expect(events).toHaveLength(2);
    expect(events).toEqual(
      expect.arrayContaining([left, event(t.users.stranger.id, ofMember, 'memberRemoved')]),
    );
  });

  it('does not bring them back when the member joins again', async () => {
    await t.share(holderId, household);
    await leave();
    await t.dataSource.query(
      'INSERT INTO household_member (household_id, user_id, role, can_edit) VALUES ($1, $2, $3, false)',
      [household, t.users.manager.id, 'member'],
    );
    expect((await t.send('manager', 'get', `/exemption-holders/${holderId}/shares`)).body).toEqual(
      [],
    );
  });

  it('ends all shares into a household that is dissolved, and keeps the holders', async () => {
    await t.share(holderId, household);
    expect((await t.send('stranger', 'delete', `/households/${household}`)).status).toBe(204);
    expect(await shared()).toEqual([]);
    expect(await t.rows('exemption_holder', t.hid())).toHaveLength(1);
  });

  it('ends them when the last member leaves', async () => {
    await t.share(holderId, household);
    await t.dataSource.query(
      'DELETE FROM household_member WHERE household_id = $1 AND user_id <> $2',
      [household, t.users.manager.id],
    );
    expect((await leave()).status).toBe(204);
    expect(await shared()).toEqual([]);
  });

  it('ends the shares of a user whose account is deleted, and only those', async () => {
    const user = await seedUser(t.app, { email: `${randomUUID()}@example.org` });
    await t.dataSource.query(
      'INSERT INTO household_member (household_id, user_id, role, can_edit) VALUES ($1, $2, $3, false)',
      [household, user.id, 'member'],
    );
    const person = await t.seedPerson(user.householdId, { userId: user.id });
    const own = randomUUID();
    await t.dataSource.query(
      'INSERT INTO exemption_holder (id, household_id, person_id, created_at) VALUES ($1, $2, $3, now())',
      [own, user.householdId, person],
    );
    await insertShare(own, user.id);
    await t.share(holderId, household);
    await t.app.get(AccountRemoval).remove(user.id, '192.0.2.1', async () => null);
    expect(await shared()).toEqual([[household, holderId]]);
    // The deletion of the account says it; its holders are gone.
    expect(await unshared()).toEqual([]);
  });

  it('leaves no share behind when the user shares and leaves at the same time', async () => {
    const put = () =>
      t.send('manager', 'put', `/exemption-holders/${holderId}/shares/${household}`);
    // Whoever waits for the lock of the household first goes first.
    for (const [first, second, statuses] of [
      [put, leave, [204, 204]],
      [leave, put, [204, 404]],
    ] as const) {
      let other: Promise<{ status: number }> | undefined;
      const [response] = await whileLocked(
        t.dataSource,
        householdLock(household),
        [() => first()],
        async () => {
          other = Promise.resolve(second());
          await lockWaitStarted(t.dataSource, 2);
        },
      );
      expect([response!.status, (await other)!.status]).toEqual(statuses);
      expect(await shared()).toEqual([]);
      await t.dataSource.query(
        `INSERT INTO household_member (household_id, user_id, role, can_edit)
         VALUES ($1, $2, 'member', false)`,
        [household, t.users.manager.id],
      );
    }
  });

  /**
   * Deleting a person takes several shares with it without the lock of the household they lead into.
   * Everything that deletes several shares locks them by household and holder first, so two such
   * transactions never wait for each other in a circle. While one waits for the first share, the
   * later one must still be free.
   */
  describe('with several shares at once', () => {
    const FIRST = '01900000-0000-7000-8000-000000000001';
    const LATER = '01900000-0000-7000-8000-000000000002';
    let kim: string;

    const lockShare = (holder: string, wait = ''): RowLock => [
      `SELECT 1 FROM exemption_share WHERE household_id = $1 AND holder_id = $2 FOR UPDATE ${wait}`,
      [household, holder],
    ];

    beforeEach(async () => {
      kim = await t.seedPerson(t.hid(), { name: 'Kim' });
      // The later one is stored first, so the order of the table is the wrong one.
      for (const [id, partner] of [
        [LATER, t.ownPersons.manager],
        [FIRST, null],
      ]) {
        await t.dataSource.query(
          `INSERT INTO exemption_holder (id, household_id, person_id, partner_person_id, created_at)
           VALUES ($1, $2, $3, $4, now())`,
          [id, t.hid(), kim, partner],
        );
        await insertShare(id!);
      }
    });
    afterEach(async () => {
      await t.clearExemption();
      await t.dataSource.query('DELETE FROM person WHERE id = $1', [kim]);
    });

    const deletePerson = () => t.send('manager', 'delete', `/persons/${kim}`);
    const dissolve = () => t.send('stranger', 'delete', `/households/${household}`);

    it.each<[string, (() => PromiseLike<{ status: number }>)[]]>([
      ['deleting a person', [deletePerson]],
      ['leaving', [() => leave()]],
      ['dissolving', [dissolve]],
      ['deleting a person while leaving', [deletePerson, () => leave()]],
      ['deleting a person while dissolving', [deletePerson, dissolve]],
    ])('%s locks them in one order', async (_, requests) => {
      const responses = await whileLocked(t.dataSource, lockShare(FIRST), requests, (runner) =>
        runner.query(...lockShare(LATER, 'NOWAIT')),
      );
      expect(responses.map(({ status }) => status)).toEqual(requests.map(() => 204));
      expect(await shared()).toEqual([]);
    });
  });
});
