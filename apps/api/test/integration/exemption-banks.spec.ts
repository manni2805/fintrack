import { randomUUID } from 'node:crypto';
import { type BankKey, ErrorCode } from '@fintrack/shared';
import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ExemptionTestApp } from './exemption-support.js';
import { seedAccount, seedHousehold } from './support.js';

/** `GET /api/households/:hid/exemption-banks`: the banks B12 offers first. */
describe('exemption banks', () => {
  const t = new ExemptionTestApp();
  let hiddenHousehold: string;

  beforeAll(async () => {
    await t.start();
    const account = (
      householdId: string,
      bankKey: BankKey | null,
      bankName: string | null = null,
    ) => seedAccount(t.app, householdId, { bankKey, bankName });
    await account(t.hid(), 'ing');
    await account(t.hid(), 'ing');
    await account(t.hid(), 'dkb');
    await account(t.hid(), null, 'Sparda');
    await account(t.hid(), null);
    // Shared with the member, who sees its accounts.
    await account(t.sharedHouseholdId, 'n26');
    // The manager is a plain member there and its accounts are not shared.
    hiddenHousehold = await seedHousehold(t.app, {
      members: [{ userId: t.users.stranger.id, role: 'admin' }, { userId: t.users.manager.id }],
      sharing: { balances: false },
    });
    await account(hiddenHousehold, 'comdirect');
    await account(t.hid('stranger'), 'santander');
  });
  afterAll(() => t.stop());

  const banks = (user: 'manager' | 'member' | 'stranger', householdId = t.hid(user)) =>
    t.send(user, 'get', `/households/${householdId}/exemption-banks`);
  const expectProblem = (response: Response, status: number, code: string) => {
    expect([response.status, response.body.code]).toEqual([status, code]);
  };

  it('lists the bank keys of every account the user may see, once each, by key', async () => {
    const response = await banks('manager');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ bankKeys: ['dkb', 'ing', 'n26'] });
  });

  it('reaches the banks of a shared household through it, not the other members’ private ones', async () => {
    expect((await banks('member')).body).toEqual({ bankKeys: ['n26'] });
    expect((await banks('stranger')).body).toEqual({ bankKeys: ['comdirect', 'santander'] });
  });

  it('leaves out a household once its accounts are no longer shared with the user', async () => {
    await t.dataSource.query('UPDATE household SET share_balances = false WHERE id = $1', [
      t.sharedHouseholdId,
    ]);
    try {
      expect((await banks('member')).body).toEqual({ bankKeys: [] });
      // An admin sees the accounts all the same.
      expect((await banks('manager')).body).toEqual({ bankKeys: ['dkb', 'ing', 'n26'] });
    } finally {
      await t.dataSource.query('UPDATE household SET share_balances = true WHERE id = $1', [
        t.sharedHouseholdId,
      ]);
    }
  });

  it('answers 401 without a session', async () => {
    expectProblem(
      await t.anonymous('get', `/households/${t.hid()}/exemption-banks`),
      401,
      ErrorCode.UNAUTHENTICATED,
    );
  });

  it('answers 404 for every household but the own private one', async () => {
    for (const householdId of [
      t.sharedHouseholdId,
      hiddenHousehold,
      t.hid('stranger'),
      randomUUID(),
    ]) {
      expectProblem(await banks('manager', householdId), 404, ErrorCode.NOT_FOUND);
    }
  });
});
