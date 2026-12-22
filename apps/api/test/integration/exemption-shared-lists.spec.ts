import { ErrorCode } from '@fintrack/shared';
import type { Response } from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ExemptionReading } from '../../src/exemption/exemption-reading.service.js';
import { HouseholdAccess } from '../../src/households/access/household-access.js';
import { ExemptionTestApp, type ExemptionUser } from './exemption-support.js';
import { seedHousehold } from './support.js';

/** The lists of S09 in a shared household: only what is shared into it (ADR 0011, exception). */
describe('exemption lists of a shared household', () => {
  const t = new ExemptionTestApp();
  let kim: string;
  let ownYear: string;
  let ownHolder: string;
  let kimYear: string;
  let kimHolder: string;

  beforeAll(async () => {
    await t.start();
    kim = await t.seedPerson(t.hid(), { name: 'Kim' });
  });
  afterAll(() => t.stop());
  beforeEach(async () => {
    ownYear = await t.createYear();
    ownHolder = await t.holderOf(ownYear);
    t.clock.advance(1);
    kimYear = await t.createYear('manager', [kim]);
    kimHolder = await t.holderOf(kimYear);
    t.clock.advance(1);
  });
  afterEach(async () => {
    await setSwitch(true);
    await t.clearExemption();
  });

  const setSwitch = (on: boolean) =>
    t.dataSource.query('UPDATE household SET share_exemption = $2 WHERE id = $1', [
      t.sharedHouseholdId,
      on,
    ]);
  const get = (list: string, user: ExemptionUser = 'member', householdId = t.sharedHouseholdId) =>
    t.send(user, 'get', `/households/${householdId}/${list}`);
  const ids = (response: Response) => {
    expect(response.status).toBe(200);
    return (response.body as { id: string }[]).map(({ id }) => id);
  };
  const expectNotFound = (response: Response) =>
    expect([response.status, response.body.code]).toEqual([404, ErrorCode.NOT_FOUND]);

  it('shows the holder and its years like the manager sees them, with who shares it', async () => {
    await t.createOrder(kimYear, { amountCents: 40_000 });
    await t.share(kimHolder);
    const holder = {
      id: kimHolder,
      householdId: t.hid(),
      assessment: 'single',
      persons: [{ id: kim, name: 'Kim' }],
    };
    expect((await get('exemption-holders')).body).toEqual([
      { ...holder, sharedByName: 'Alex Muster' },
    ]);
    const own = (await get('exemption-years', 'manager', t.hid())).body as { id: string }[];
    const managers = own.find(({ id }) => id === kimYear);
    expect(managers).toMatchObject({ holder, distributedCents: 40_000 });
    expect((await get('exemption-years')).body).toEqual([
      { ...managers, holder: { ...holder, sharedByName: 'Alex Muster' } },
    ]);
  });

  it('names nobody to the managing user, who reads their own holder there', async () => {
    await t.share(kimHolder);
    const response = await get('exemption-holders', 'manager');
    expect(ids(response)).toEqual([kimHolder]);
    expect(response.body[0]).not.toHaveProperty('sharedByName');
  });

  it('shows the holders of several members, oldest first, and filters the years', async () => {
    const memberYear = await t.createYear('member');
    const memberHolder = await t.holderOf(memberYear);
    t.clock.advance(1);
    const lastYear = await t.createYear('manager', [kim], 2025);
    await t.share(kimHolder);
    await t.dataSource.query(
      'INSERT INTO exemption_share (household_id, holder_id, created_at) VALUES ($1, $2, now())',
      [t.sharedHouseholdId, memberHolder],
    );
    const holders = await get('exemption-holders');
    expect(ids(holders)).toEqual([kimHolder, memberHolder]);
    expect(holders.body.map((one: { sharedByName?: string }) => one.sharedByName)).toEqual([
      'Alex Muster',
      undefined,
    ]);
    expect(ids(await get('exemption-years'))).toEqual([lastYear, kimYear, memberYear]);
    expect(ids(await get('exemption-years?taxYear=2026'))).toEqual([kimYear, memberYear]);
  });

  it('follows the share from one read to the next', async () => {
    await t.share(ownHolder);
    expect(ids(await get('exemption-years'))).toEqual([ownYear]);
    await t.send(
      'manager',
      'delete',
      `/exemption-holders/${ownHolder}/shares/${t.sharedHouseholdId}`,
    );
    expect(ids(await get('exemption-years'))).toEqual([]);
    expect(ids(await get('exemption-holders'))).toEqual([]);
  });

  it('does not show what is shared into another household', async () => {
    const other = await seedHousehold(t.app, {
      members: [{ userId: t.users.manager.id, role: 'admin' }, { userId: t.users.stranger.id }],
    });
    await t.share(ownHolder, other);
    for (const list of ['exemption-years', 'exemption-holders']) {
      expect(ids(await get(list))).toEqual([]);
      expect(ids(await get(list, 'stranger', other))).toHaveLength(1);
      expectNotFound(await get(list, 'member', other));
      expectNotFound(await get(list, 'stranger'));
    }
  });

  it('hides everything while the switch is off, also from the admin who shares', async () => {
    await t.share(ownHolder);
    await setSwitch(false);
    for (const list of ['exemption-years', 'exemption-holders']) {
      for (const user of ['manager', 'member'] as const) expectNotFound(await get(list, user));
    }
    await setSwitch(true);
    expect(ids(await get('exemption-years'))).toEqual([ownYear]);
  });

  it('loses a year that moves to a holder who is not shared', async () => {
    await t.share(kimHolder);
    await t.send('manager', 'delete', `/exemption-years/${ownYear}`);
    const moved = await t
      .send('manager', 'patch', `/exemption-years/${kimYear}`)
      .send({ personIds: [kim, t.ownPersons.manager] });
    expect(moved.status).toBe(200);
    expect(ids(await get('exemption-years'))).toEqual([]);
    expect(ids(await get('exemption-holders'))).toEqual([kimHolder]);
  });

  it('never shows the persons or the banks, and starts no year there', async () => {
    await t.share(ownHolder);
    for (const user of ['manager', 'member'] as const) {
      expectNotFound(await get('persons', user));
      expectNotFound(await get('exemption-banks', user));
      expectNotFound(
        await t
          .send(user, 'post', `/households/${t.sharedHouseholdId}/exemption-years`)
          .send({ id: t.newId(), taxYear: 2026, personIds: [t.ownPersons[user]] }),
      );
      expectNotFound(
        await t
          .send(user, 'post', `/households/${t.sharedHouseholdId}/persons`)
          .send({ id: t.newId(), name: 'Neu' }),
      );
    }
    expect(await t.rows('exemption_year', t.sharedHouseholdId)).toEqual([]);
    expect(await t.rows('person', t.sharedHouseholdId)).toEqual([]);
  });

  it('checks again after the guard: a switch turned off or a membership that ended', async () => {
    await t.share(ownHolder);
    const reading = t.app.get(ExemptionReading);
    const context = await t.app
      .get(HouseholdAccess)
      .require(t.users.member.id, t.sharedHouseholdId, 'exemption.read');
    const read = () => reading.inHousehold(context, (reader) => reader.holders());
    expect(await read()).toHaveLength(1);
    await setSwitch(false);
    await expect(read()).rejects.toMatchObject({ code: ErrorCode.NOT_FOUND });
    await setSwitch(true);
    const member = [t.sharedHouseholdId, t.users.member.id];
    await t.dataSource.query(
      'DELETE FROM household_member WHERE household_id = $1 AND user_id = $2',
      member,
    );
    try {
      await expect(read()).rejects.toMatchObject({ code: ErrorCode.NOT_FOUND });
    } finally {
      await t.dataSource.query(
        'INSERT INTO household_member (household_id, user_id, role, can_edit) VALUES ($1, $2, $3, false)',
        [...member, 'member'],
      );
    }
  });
});
