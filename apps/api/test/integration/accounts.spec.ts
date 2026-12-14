import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AccountsTestApp, type Person } from './account-support.js';
import { seedAccount } from './support.js';

describe('accounts of a household (S06, B09)', () => {
  const t = new AccountsTestApp();
  let hid: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
  });

  const list = (person: Person, householdId = hid) =>
    t.send(person, 'get', `/households/${householdId}/accounts`);

  describe('GET /api/households/:hid/accounts', () => {
    it('lists the accounts by creation, also after a balance changed', async () => {
      const [a, b, c] = [
        '0193a000-0000-7000-8000-00000000000a',
        '0193a000-0000-7000-8000-00000000000b',
        '0193a000-0000-7000-8000-00000000000c',
      ];
      const [early, late] = [new Date('2026-12-01T08:00:00Z'), new Date('2026-12-02T08:00:00Z')];
      await seedAccount(t.app, hid, { id: c, createdAt: early, balanceUpdatedAt: late });
      await seedAccount(t.app, hid, { id: a, createdAt: late, ownerId: t.users.viewer.id });
      await seedAccount(t.app, hid, { id: b, createdAt: early });
      await seedAccount(t.app, t.users.viewer.householdId);

      const response = await list('viewer');
      expect(response.status).toBe(200);
      expect(
        (response.body as { id: string; ownedByMe: boolean }[]).map((x) => [x.id, x.ownedByMe]),
      ).toEqual([
        [b, false],
        [c, false],
        [a, true],
      ]);
    });

    it('never says who owns or created an account', async () => {
      await seedAccount(t.app, hid, { ownerId: t.users.editor.id });
      const { text, body: accounts } = await list('admin');
      expect(Object.keys((accounts as object[])[0]!).sort()).toEqual([
        'attentionIgnoredAt',
        'balanceCents',
        'balanceUpdatedAt',
        'bankKey',
        'bankName',
        'createdAt',
        'householdId',
        'id',
        'name',
        'ownedByMe',
        'type',
      ]);
      expect(text).not.toContain(t.users.editor.id);
    });

    it.each<[Person, boolean, number]>([
      ['admin', true, 200],
      ['admin', false, 200],
      ['editor', true, 200],
      ['editor', false, 404],
      ['viewer', true, 200],
      ['viewer', false, 404],
      ['stranger', true, 404],
    ])('answers %s with shared balances %s: %i', async (person, balances, status) => {
      expect((await list(person, await t.household({ balances }))).status).toBe(status);
    });

    it('needs a session', async () => {
      expect((await request(t.server).get(`/api/households/${hid}/accounts`)).status).toBe(401);
    });
  });
});
