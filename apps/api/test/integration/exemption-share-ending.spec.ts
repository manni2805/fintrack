import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ExemptionTestApp } from './exemption-support.js';
import { type RowLock, householdLock, whileLocked } from './locks.js';
import { auditEvents, seedHousehold } from './support.js';

/**
 * A share ends with the membership of the managing user, or with the household it leads into (ADR
 * 0011, exception). Nobody can read through a share that is left behind.
 */
describe('the end of an exemption share', () => {
  const t = new ExemptionTestApp();
  let holderId: string;
  let shared: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    holderId = await t.holderOf(await t.createYear());
    shared = await seedHousehold(t.app, {
      members: [
        { userId: t.users.stranger.id, role: 'admin' },
        { userId: t.users.manager.id },
        { userId: t.users.member.id },
      ],
    });
  });
  afterEach(async () => {
    await t.clearExemption();
    await t.dataSource.query('DELETE FROM household WHERE id = $1', [shared]);
  });

  const leave = () => t.send('manager', 'post', `/households/${shared}/leave`);
  const dissolve = () => t.send('stranger', 'delete', `/households/${shared}`);
  const insertShare = (holder: string, sharedBy: string | null) =>
    t.dataSource.query(
      `INSERT INTO exemption_share (household_id, holder_id, shared_by, created_at)
       VALUES ($1, $2, $3, $4)`,
      [shared, holder, sharedBy, t.clock.now()],
    );

  /** The holder of another member, shared into the same household. */
  const shareOfMember = async () => {
    const holder = await t.holderOf(await t.createYear('member'));
    await insertShare(holder, t.users.member.id);
    return holder;
  };

  it('comes when the managing user leaves: only their shares, only into this household', async () => {
    const ofMember = await shareOfMember();
    await t.share(holderId, shared);
    await t.share(holderId);
    expect((await leave()).status).toBe(204);
    expect(await t.storedShares()).toEqual(
      expect.arrayContaining([
        [shared, ofMember, t.users.member.id],
        [t.sharedHouseholdId, holderId, t.users.manager.id],
      ]),
    );
    expect(await t.storedShares()).toHaveLength(2);
  });

  it('comes when an admin removes the managing user', async () => {
    const ofMember = await shareOfMember();
    await t.share(holderId, shared);
    const response = await t.send(
      'stranger',
      'delete',
      `/households/${shared}/members/${t.users.manager.id}`,
    );
    expect(response.status).toBe(204);
    expect(await t.storedShares()).toEqual([[shared, ofMember, t.users.member.id]]);
  });

  it('is in the audit log with who caused it and why', async () => {
    const events = async () =>
      (await auditEvents(t.app, 'exemption.unshared')).filter(
        ({ household_id }) => household_id === shared,
      );
    const event = (actor: string, holder: string, reason: string) => ({
      actor_user_id: actor,
      household_id: shared,
      target_type: 'exemption_holder',
      target_id: holder,
      meta: { reason },
    });
    const ofMember = await shareOfMember();
    await t.share(holderId, shared);
    await leave();
    const left = event(t.users.manager.id, holderId, 'memberLeft');
    expect(await events()).toEqual([left]);
    await t.send('stranger', 'delete', `/households/${shared}/members/${t.users.member.id}`);
    expect(await events()).toEqual(
      expect.arrayContaining([left, event(t.users.stranger.id, ofMember, 'memberRemoved')]),
    );
    expect(await events()).toHaveLength(2);
  });

  it('does not depend on `shared_by`, which can be empty', async () => {
    await insertShare(holderId, null);
    expect((await leave()).status).toBe(204);
    expect(await t.storedShares()).toEqual([]);
  });

  it('is final: joining again does not bring the share back', async () => {
    await t.share(holderId, shared);
    await leave();
    await t.dataSource.query(
      `INSERT INTO household_member (household_id, user_id, role, can_edit, joined_at)
       VALUES ($1, $2, 'member', false, $3)`,
      [shared, t.users.manager.id, t.clock.now()],
    );
    const response = await t.send('manager', 'get', `/exemption-holders/${holderId}/shares`);
    expect([response.status, response.body]).toEqual([200, []]);
  });

  it('comes with the end of the household, and the holder stays', async () => {
    await t.share(holderId, shared);
    expect((await dissolve()).status).toBe(204);
    expect(await t.storedShares()).toEqual([]);
    expect(await t.rows('exemption_holder', t.hid())).toHaveLength(1);
  });

  it('leaves no share behind when sharing and leaving come at once', async () => {
    const responses = await whileLocked(t.dataSource, householdLock(shared), [
      () => t.send('manager', 'put', `/exemption-holders/${holderId}/shares/${shared}`),
      () => leave(),
    ]);
    // Whichever comes first: the share is removed with the membership, or not made at all.
    expect([204, 404]).toContain(responses[0]!.status);
    expect(responses[1]!.status).toBe(204);
    expect(await t.storedShares()).toEqual([]);
  });

  describe('locks the shares in the order of household and holder', () => {
    let kim: string;
    let first: string;
    let last: string;

    // Two holders of one person without years, stored against the order of their ids.
    beforeEach(async () => {
      kim = await t.seedPerson(t.hid(), { name: 'Kim' });
      [first, last] = [randomUUID(), randomUUID()].sort() as [string, string];
      for (const [holder, partner] of [
        [last, null],
        [first, t.ownPersons.manager],
      ] as const) {
        await t.dataSource.query(
          `INSERT INTO exemption_holder (id, household_id, person_id, partner_person_id, created_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [holder, t.hid(), kim, partner, t.clock.now()],
        );
        await insertShare(holder, t.users.manager.id);
      }
    });
    afterEach(async () => {
      await t.clearExemption();
      await t.dataSource.query('DELETE FROM person WHERE id = $1', [kim]);
    });

    const shareLock = (holder: string): RowLock => [
      'SELECT 1 FROM exemption_share WHERE household_id = $1 AND holder_id = $2 FOR UPDATE',
      [shared, holder],
    ];
    const deletePerson = () => t.send('manager', 'delete', `/persons/${kim}`);

    it.each([
      ['deleting the person', [deletePerson]],
      ['leaving', [leave]],
      ['dissolving the household', [dissolve]],
      ['deleting the person while leaving', [deletePerson, leave]],
      ['deleting the person while the household is dissolved', [deletePerson, dissolve]],
    ])('%s', async (_name, requests) => {
      const responses = await whileLocked(
        t.dataSource,
        shareLock(first),
        requests.map((send) => () => send()),
        // All wait for the first share, so nobody may hold the last one: that is a deadlock.
        (runner) => {
          const [statement, parameters] = shareLock(last);
          return runner.query(`${statement} NOWAIT`, parameters);
        },
      );
      expect(responses.map(({ status }) => status)).toEqual(requests.map(() => 204));
      expect(await t.storedShares()).toEqual([]);
    });
  });
});
