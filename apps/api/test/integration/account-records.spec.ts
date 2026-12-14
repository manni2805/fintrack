import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Account } from '../../src/accounts/account.entity.js';
import { AccountsTestApp, type Person } from './account-support.js';
import { SAME_ORIGIN, seedAccount } from './support.js';

const UPDATED = new Date('2026-11-01T08:00:00.000Z');
const IGNORED = new Date('2026-12-05T08:00:00.000Z');

describe('a single account (S07, B09)', () => {
  const t = new AccountsTestApp();
  let hid: string;
  let id: string;

  /** An account of the editor with every column set. */
  const seed = (householdId: string, values: Partial<Account> = {}) =>
    seedAccount(t.app, householdId, {
      ownerId: t.users.editor.id,
      name: 'Tagesgeld',
      type: 'savings',
      bankKey: 'ing',
      balanceCents: 845_000,
      balanceUpdatedAt: UPDATED,
      attentionIgnoredAt: IGNORED,
      createdAt: UPDATED,
      ...values,
    });
  const read = async () => (await t.stored(hid))[0]!;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    id = await seed(hid);
  });

  type Method = 'get' | 'patch';
  const call = (person: Person, method: Method, path: string, body?: object) => {
    const pending = t.send(person, method, `/accounts/${path}`);
    return body === undefined ? pending : pending.send(body);
  };

  /** Every endpoint of a short path with a body that is valid and changes something. */
  const ENDPOINTS: [Method, string, object | undefined][] = [
    ['get', '', undefined],
    ['patch', '', { name: 'Neu' }],
  ];

  describe.each(ENDPOINTS)('%s /api/accounts/:id%s', (method, suffix, body) => {
    it('answers 404 for another household, a missing and a malformed id', async () => {
      const before = await read();
      for (const [person, path] of [
        ['stranger', id],
        ['admin', randomUUID()],
        ['admin', 'not-a-uuid'],
      ] as const) {
        const response = await call(person, method, path + suffix, body);
        expect(response.status).toBe(404);
        expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
      }
      expect(await read()).toEqual(before);
    });

    it('needs a session', async () => {
      const client = request(t.server);
      const response = await client[method](`/api/accounts/${id}${suffix}`)
        .set(SAME_ORIGIN)
        .send(body);
      expect(response.status).toBe(401);
    });

    if (method === 'get') return;
    it('needs the CSRF token', async () => {
      const before = await read();
      const response = await call('admin', method, id + suffix, body).set('X-CSRF-Token', 'forged');
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
      expect(await read()).toEqual(before);
    });
  });

  /** The matrix of ADR 0011: who, owns the account, balances shared, expected status. */
  type Row = [Person, boolean, boolean, number];
  const checkMatrix = (method: Method, suffix: string, body: object | undefined, rows: Row[]) =>
    it.each(rows)(
      '%s, owner %s, balances shared %s: %i',
      async (person, owns, balances, status) => {
        hid = await t.household({ balances });
        id = await seed(hid, { ownerId: owns ? t.users[person].id : null });
        const before = await read();
        const response = await call(person, method, id + suffix, body);
        expect(response.status).toBe(status);
        if (status >= 400) expect(await read()).toEqual(before);
      },
    );

  describe('GET /api/accounts/:id', () => {
    it('answers the account', async () => {
      const response = await call('editor', 'get', id);
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        id,
        householdId: hid,
        name: 'Tagesgeld',
        type: 'savings',
        bankKey: 'ing',
        bankName: null,
        balanceCents: 845_000,
        balanceUpdatedAt: UPDATED.toISOString(),
        attentionIgnoredAt: IGNORED.toISOString(),
        ownedByMe: true,
        createdAt: UPDATED.toISOString(),
      });
      expect((await call('viewer', 'get', id)).body).toMatchObject({ ownedByMe: false });
    });

    checkMatrix('get', '', undefined, [
      ['admin', false, true, 200],
      ['admin', false, false, 200],
      ['editor', false, true, 200],
      ['editor', false, false, 404],
      ['viewer', false, true, 200],
      ['viewer', true, false, 404],
    ]);
  });

  describe('PATCH /api/accounts/:id', () => {
    it('changes only the fields sent and leaves the balance and its times', async () => {
      const before = await read();
      const response = await call('editor', 'patch', id, { name: ' Notgroschen ' });
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        name: 'Notgroschen',
        type: 'savings',
        ownedByMe: true,
      });
      expect(await read()).toEqual({ ...before, name: 'Notgroschen' });

      await call('admin', 'patch', id, { type: 'depot', bankKey: null, bankName: 'Meine Bank' });
      expect(await read()).toEqual({
        ...before,
        name: 'Notgroschen',
        type: 'depot',
        bankKey: null,
        bankName: 'Meine Bank',
      });
    });

    it('changes nothing for an empty body', async () => {
      const before = await read();
      expect((await call('admin', 'patch', id, {})).status).toBe(200);
      expect(await read()).toEqual(before);
    });

    it.each<[string, object, Record<string, string>]>([
      ['a balance', { balanceCents: 1 }, { balanceCents: 'UNKNOWN_FIELD' }],
      ['an owner', { ownerId: randomUUID() }, { ownerId: 'UNKNOWN_FIELD' }],
      ['no name', { name: null }, { name: 'IS_NOT_EMPTY' }],
      ['no type', { type: null }, { type: 'IS_IN' }],
      ['an unknown bank', { bankKey: 'my-bank' }, { bankKey: 'IS_IN' }],
      ['a second bank', { bankName: 'Meine Bank' }, { bankName: 'BANK_KEY_AND_NAME' }],
    ])('refuses %s', async (_, values, errors) => {
      const before = await read();
      const response = await call('admin', 'patch', id, values);
      expect(response.status).toBe(400);
      const { errors: received } = response.body as { errors: Record<string, { code: string }> };
      expect(Object.fromEntries(Object.entries(received).map(([k, v]) => [k, v.code]))).toEqual(
        errors,
      );
      expect(await read()).toEqual(before);
    });

    it('refuses the name of another account, but not another spelling of its own', async () => {
      await seedAccount(t.app, hid, { name: 'Girokonto', createdAt: IGNORED });
      const taken = await call('admin', 'patch', id, { name: 'GIROKONTO' });
      expect(taken.status).toBe(400);
      expect(taken.body).toMatchObject({ errors: { name: { code: 'ACCOUNT_NAME_TAKEN' } } });
      expect((await call('admin', 'patch', id, { name: 'TAGESGELD' })).status).toBe(200);
      expect((await read()).name).toBe('TAGESGELD');
    });

    checkMatrix('patch', '', { name: 'Neu' }, [
      ['admin', false, true, 200],
      ['admin', false, false, 200],
      ['editor', false, true, 403],
      ['editor', true, true, 200],
      ['editor', true, false, 404],
      ['viewer', false, true, 403],
      ['viewer', true, true, 200],
      ['viewer', true, false, 404],
    ]);
  });
});
