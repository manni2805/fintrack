import { ErrorCode } from '@fintrack/shared';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ExemptionTestApp, type ExemptionUser } from './exemption-support.js';
import { type RowLock, whileLocked } from './locks.js';
import { seedHousehold } from './support.js';

/**
 * `GET /api/households/:hid/exemption-holders` and `…/exemption-years` in a shared household: the
 * holders shared into it, read-only (ADR 0011, exception).
 */
describe('exemption lists of a shared household', () => {
  const t = new ExemptionTestApp();
  let kim: string;
  let yearId: string;
  let holderId: string;
  /** A second shared household of the manager and the member; the member is its admin. */
  let second: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    kim = await t.seedPerson(t.hid(), { name: 'Kim' });
    yearId = await t.createYear();
    holderId = await t.holderOf(yearId);
    second = await seedHousehold(t.app, {
      members: [{ userId: t.users.member.id, role: 'admin' }, { userId: t.users.manager.id }],
    });
  });
  afterEach(async () => {
    await t.clearExemption();
    await t.dataSource.query('DELETE FROM person WHERE id = $1', [kim]);
    await t.dataSource.query('DELETE FROM household WHERE id = $1', [second]);
  });

  const LISTS = ['exemption-holders', 'exemption-years'] as const;
  const get = (list: string, user: ExemptionUser = 'member', householdId = t.sharedHouseholdId) =>
    t.send(user, 'get', `/households/${householdId}/${list}`);
  const idsOf = async (list: string, user?: ExemptionUser, householdId?: string) => {
    const response = await get(list, user, householdId);
    expect(response.status).toBe(200);
    return (response.body as { id: string }[]).map(({ id }) => id);
  };
  const setSwitch = (householdId: string, on: boolean) =>
    t.dataSource.query('UPDATE household SET share_exemption = $2 WHERE id = $1', [
      householdId,
      on,
    ]);

  it('show what is shared like the managing user sees it, and who shared it', async () => {
    await t.createOrder(yearId, { amountCents: 12_345 });
    await t.share(holderId);
    const [ownHolder] = (await get('exemption-holders', 'manager', t.hid())).body;
    const [ownYear] = (await get('exemption-years', 'manager', t.hid())).body;
    expect(ownHolder).not.toHaveProperty('sharedByName');
    const holder = { ...ownHolder, sharedByName: 'Alex Muster' };
    // The managing user reads through the share here, too.
    for (const user of ['member', 'manager'] as const) {
      expect((await get('exemption-holders', user)).body).toEqual([holder]);
      expect((await get('exemption-years', user)).body).toEqual([{ ...ownYear, holder }]);
    }
  });

  it('leave out every holder that is not shared into this household', async () => {
    const other = await t.createYear('manager', [kim]);
    const otherHolder = await t.holderOf(other);
    await t.share(holderId);
    await t.share(otherHolder, second);
    // The member's own data is in their private household only.
    await t.createYear('member');
    expect(await idsOf('exemption-holders')).toEqual([holderId]);
    expect(await idsOf('exemption-years')).toEqual([yearId]);
    expect(await idsOf('exemption-holders', 'member', second)).toEqual([otherHolder]);
    expect(await idsOf('exemption-years', 'member', second)).toEqual([other]);
    expect(JSON.stringify((await get('exemption-years')).body)).not.toContain('Kim');
  });

  it('show the holders of several members, each with who shared it', async () => {
    const ofMember = await t.holderOf(await t.createYear('member'));
    await t.share(holderId);
    const path = `/exemption-holders/${ofMember}/shares/${t.sharedHouseholdId}`;
    expect((await t.send('member', 'put', path)).status).toBe(204);
    const names = Object.fromEntries(
      (await get('exemption-holders')).body.map((holder: { id: string; sharedByName: string }) => [
        holder.id,
        holder.sharedByName,
      ]),
    );
    expect(names).toEqual({ [holderId]: 'Alex Muster', [ofMember]: 'Sam Muster' });
  });

  it('filter by tax year', async () => {
    const before = await t.createYear('manager', undefined, 2025);
    await t.share(holderId);
    expect(await idsOf('exemption-years')).toEqual([before, yearId]);
    expect(await idsOf('exemption-years?taxYear=2025')).toEqual([before]);
    expect(await idsOf('exemption-years?taxYear=2024')).toEqual([]);
  });

  describe.each(LISTS)('%s', (list) => {
    it('is empty while nothing is shared, and again after the share is taken back', async () => {
      expect(await idsOf(list)).toEqual([]);
      await t.share(holderId);
      expect(await idsOf(list)).toHaveLength(1);
      await t.send(
        'manager',
        'delete',
        `/exemption-holders/${holderId}/shares/${t.sharedHouseholdId}`,
      );
      expect(await idsOf(list)).toEqual([]);
    });

    it('answers 404 while the switch of the household is off, also to its admin', async () => {
      await t.share(holderId, second);
      expect(await idsOf(list, 'member', second)).toHaveLength(1);
      await setSwitch(second, false);
      // The member is admin of the second household, the manager is not.
      for (const user of ['member', 'manager'] as const) {
        const response = await get(list, user, second);
        expect([response.status, response.body.code]).toEqual([404, ErrorCode.NOT_FOUND]);
      }
      await setSwitch(second, true);
      expect(await idsOf(list, 'member', second)).toHaveLength(1);
    });

    it('answers 404 to somebody who is not a member, or not any more', async () => {
      await t.share(holderId, second);
      expect((await get(list, 'stranger', second)).status).toBe(404);
      await t.dataSource.query(
        `UPDATE household_member SET role = 'admin' WHERE household_id = $1 AND user_id = $2`,
        [second, t.users.manager.id],
      );
      const path = `/households/${second}/members/${t.users.member.id}`;
      expect((await t.send('manager', 'delete', path)).status).toBe(204);
      expect((await get(list, 'member', second)).status).toBe(404);
    });
  });

  it('come from one moment: nothing that changes while they are read', async () => {
    await t.share(holderId);
    // The check has passed when the read waits for the orders.
    const orders: RowLock = ['LOCK TABLE exemption_order IN ACCESS EXCLUSIVE MODE', []];
    const [response] = await whileLocked(
      t.dataSource,
      orders,
      [() => get('exemption-years')],
      async (runner) => {
        await runner.query('UPDATE household SET share_exemption = false WHERE id = $1', [
          t.sharedHouseholdId,
        ]);
        await runner.query('UPDATE exemption_year SET rolled_over = true WHERE id = $1', [yearId]);
      },
    );
    await setSwitch(t.sharedHouseholdId, true);
    expect(response!.status).toBe(200);
    expect(response!.body).toMatchObject([{ id: yearId, rolledOver: false }]);
  });
});
