import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import type { Response } from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ExemptionTestApp, type ExemptionUser } from './exemption-support.js';
import { householdLock, whileLocked } from './locks.js';
import { auditEvents, seedHousehold } from './support.js';

/** `/api/exemption-holders/:id/shares`: where a holder can be seen (B33; ADR 0011, exception). */
describe('exemption shares', () => {
  const t = new ExemptionTestApp();
  let holderId: string;
  let second: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    holderId = await t.holderOf(await t.createYear());
    // The manager is a plain member here, and the household shows no exemption data.
    second = await seedHousehold(t.app, {
      name: 'WG',
      members: [{ userId: t.users.stranger.id, role: 'admin' }, { userId: t.users.manager.id }],
      sharing: { exemption: false },
    });
  });
  afterEach(async () => {
    await t.clearExemption();
    await t.dataSource.query('DELETE FROM household WHERE id = $1', [second]);
  });

  const path = (householdId: string, holder = holderId) =>
    `/exemption-holders/${holder}/shares/${householdId}`;
  const put = (householdId: string, user: ExemptionUser = 'manager', holder = holderId) =>
    t.send(user, 'put', path(householdId, holder));
  const remove = (householdId: string, user: ExemptionUser = 'manager', holder = holderId) =>
    t.send(user, 'delete', path(householdId, holder));
  const list = (user: ExemptionUser = 'manager', holder = holderId) =>
    t.send(user, 'get', `/exemption-holders/${holder}/shares`);
  const expectProblem = (response: Response, status: number, code: string) => {
    expect([response.status, response.body.code]).toEqual([status, code]);
  };

  it('shares a holder and lists the households, oldest share first', async () => {
    expect((await list()).body).toEqual([]);
    const created = await put(t.sharedHouseholdId);
    expect([created.status, created.text]).toEqual([204, '']);
    const firstAt = t.clock.now().toISOString();
    t.clock.advance(1);
    // As a plain member, and although the household's switch is off (B33).
    expect((await put(second)).status).toBe(204);
    const response = await list();
    expect(response.status).toBe(200);
    expect(response.body).toEqual([
      { householdId: t.sharedHouseholdId, createdAt: firstAt },
      { householdId: second, createdAt: t.clock.now().toISOString() },
    ]);
    expect(await t.storedShares()).toEqual([
      [t.sharedHouseholdId, holderId, t.users.manager.id],
      [second, holderId, t.users.manager.id],
    ]);
  });

  it('shares again without a change, also with ids in upper case', async () => {
    await t.share(holderId);
    const before = (await list()).body;
    t.clock.advance(1);
    expect((await put(t.sharedHouseholdId)).status).toBe(204);
    expect(
      (await put(t.sharedHouseholdId.toUpperCase(), 'manager', holderId.toUpperCase())).status,
    ).toBe(204);
    expect((await list()).body).toEqual(before);
  });

  it('takes one share back and leaves the others; a missing one is no error', async () => {
    await t.share(holderId);
    await t.share(holderId, second);
    expect((await remove(t.sharedHouseholdId)).status).toBe(204);
    expect((await remove(t.sharedHouseholdId)).status).toBe(204);
    expect(await t.storedShares()).toEqual([[second, holderId, t.users.manager.id]]);
  });

  it('tells nobody: no notification', async () => {
    await t.share(holderId);
    await remove(t.sharedHouseholdId);
    expect(await t.dataSource.query('SELECT 1 FROM notification')).toEqual([]);
  });

  it('records each change once in the audit log, with ids only', async () => {
    // Shared twice and taken back twice: one event each.
    for (const send of [put, put, remove, remove]) await send(second);
    for (const action of ['exemption.shared', 'exemption.unshared'] as const) {
      const events = await auditEvents(t.app, action);
      expect(events.filter(({ household_id }) => household_id === second)).toEqual([
        {
          actor_user_id: t.users.manager.id,
          household_id: second,
          target_type: 'exemption_holder',
          target_id: holderId,
          meta: {},
        },
      ]);
    }
  });

  it('answers the same 404 for every household or holder it cannot share', async () => {
    const strangerHolder = await t.holderOf(await t.createYear('stranger'));
    const notMember = await seedHousehold(t.app, {
      members: [{ userId: t.users.stranger.id, role: 'admin' }],
    });
    const cases: [string, string, string][] = [
      ['the own private household', t.hid(), holderId],
      ['the private household of somebody else', t.hid('member'), holderId],
      ['a household the user is not in', notMember, holderId],
      ['an unknown household', randomUUID(), holderId],
      ['no UUID as household', 'household', holderId],
      ['the holder of somebody else', second, strangerHolder],
      ['an unknown holder', second, randomUUID()],
      ['no UUID as holder', second, 'holder'],
    ];
    const answers = new Set<string>();
    for (const [name, householdId, holder] of cases) {
      for (const send of [put, remove]) {
        const response = await send(householdId, 'manager', holder);
        expect([name, response.status, response.body.code]).toEqual([
          name,
          404,
          ErrorCode.NOT_FOUND,
        ]);
        answers.add(JSON.stringify(response.body));
      }
    }
    expect(answers.size).toBe(1);
    expect(await t.storedShares()).toEqual([]);
  });

  it('lets nobody but the managing user see or change the shares, not even a reader', async () => {
    await t.share(holderId);
    await t.share(holderId, second);
    const before = await t.storedShares();
    // The member reads the holder in the shared household; the stranger is admin of the second.
    for (const [user, householdId] of [
      ['member', t.sharedHouseholdId],
      ['stranger', second],
    ] as const) {
      expectProblem(await list(user), 404, ErrorCode.NOT_FOUND);
      expectProblem(await put(householdId, user), 404, ErrorCode.NOT_FOUND);
      expectProblem(await remove(householdId, user), 404, ErrorCode.NOT_FOUND);
    }
    expect(await t.storedShares()).toEqual(before);
  });

  it('leaves out a household the user is no longer a member of', async () => {
    await t.share(holderId, second);
    await t.dataSource.query(
      'DELETE FROM household_member WHERE household_id = $1 AND user_id = $2',
      [second, t.users.manager.id],
    );
    expect((await list()).body).toEqual([]);
    expectProblem(await remove(second), 404, ErrorCode.NOT_FOUND);
  });

  it('answers 401 without a session and 403 without a CSRF token', async () => {
    for (const response of [
      await t.anonymous('get', `/exemption-holders/${holderId}/shares`),
      await t.anonymous('put', path(t.sharedHouseholdId)),
      await t.anonymous('delete', path(t.sharedHouseholdId)),
    ]) {
      expectProblem(response, 401, ErrorCode.UNAUTHENTICATED);
    }
    for (const method of ['put', 'delete'] as const) {
      expectProblem(
        await t.send('manager', method, path(t.sharedHouseholdId)).set('X-CSRF-Token', 'wrong'),
        403,
        ErrorCode.CSRF_INVALID,
      );
    }
    expect(await t.storedShares()).toEqual([]);
  });

  describe('while something else changes', () => {
    it('does not share into a household the user leaves meanwhile', async () => {
      const [response] = await whileLocked(
        t.dataSource,
        householdLock(second),
        [() => put(second)],
        (runner) =>
          runner.query('DELETE FROM household_member WHERE household_id = $1 AND user_id = $2', [
            second,
            t.users.manager.id,
          ]),
      );
      expectProblem(response!, 404, ErrorCode.NOT_FOUND);
      expect(await t.storedShares()).toEqual([]);
    });

    it('does not share a holder that is deleted meanwhile', async () => {
      const [response] = await whileLocked(
        t.dataSource,
        householdLock(t.hid()),
        [() => put(second)],
        (runner) => runner.query('DELETE FROM exemption_holder WHERE id = $1', [holderId]),
      );
      expectProblem(response!, 404, ErrorCode.NOT_FOUND);
    });

    it('stores one share when the same request comes twice at once', async () => {
      const responses = await whileLocked(t.dataSource, householdLock(second), [
        () => put(second),
        () => put(second),
      ]);
      expect(responses.map(({ status }) => status)).toEqual([204, 204]);
      expect(await t.storedShares()).toHaveLength(1);
    });
  });
});
