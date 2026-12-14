import { randomUUID } from 'node:crypto';
import { ErrorCode, MAX_BALANCE_CENTS, MIN_BALANCE_CENTS } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Account } from '../../src/accounts/account.entity.js';
import { AccountsTestApp, type Person } from './account-support.js';
import { SAME_ORIGIN, seedAccount } from './support.js';

const UPDATED = new Date('2026-11-01T08:00:00.000Z');
const IGNORED = new Date('2026-12-05T08:00:00.000Z');

describe('a single account (S07, B09, B10)', () => {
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

  type Method = 'get' | 'patch' | 'put' | 'post' | 'delete';
  const call = (person: Person, method: Method, path: string, body?: object) => {
    const pending = t.send(person, method, `/accounts/${path}`);
    return body === undefined ? pending : pending.send(body);
  };

  /** The field errors of a response as `{ field: code }`. */
  const codesOf = (response: request.Response) =>
    Object.fromEntries(
      Object.entries((response.body as { errors: Record<string, { code: string }> }).errors).map(
        ([field, { code }]) => [field, code],
      ),
    );

  /** Every endpoint of a short path with a body that is valid and changes something. */
  const ENDPOINTS: [Method, string, object | undefined][] = [
    ['get', '', undefined],
    ['patch', '', { name: 'Neu' }],
    ['put', '/balance', { balanceCents: 100 }],
    ['post', '/attention/ignore', undefined],
    ['delete', '', undefined],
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
      expect(codesOf(response)).toEqual(errors);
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

  /** Who may set the balance may also ignore the reminder to check it (ADR 0011). */
  const BALANCE_ROWS: Row[] = [
    ['admin', false, true, 200],
    ['admin', false, false, 200],
    ['editor', false, true, 200],
    ['editor', true, false, 404],
    ['viewer', false, true, 403],
    ['viewer', true, true, 200],
    ['viewer', true, false, 404],
  ];

  describe('PUT /api/accounts/:id/balance', () => {
    const put = (person: Person, balanceCents: unknown) =>
      call(person, 'put', `${id}/balance`, { balanceCents });

    it('sets the balance and its time and ends "Ignore"', async () => {
      const before = await read();
      const response = await put('editor', -1250);
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        balanceCents: -1250,
        balanceUpdatedAt: t.clock.now().toISOString(),
        attentionIgnoredAt: null,
      });
      expect(await read()).toEqual({
        ...before,
        balanceCents: -1250,
        balanceUpdatedAt: t.clock.now(),
        attentionIgnoredAt: null,
      });
    });

    it('counts the same amount as checked', async () => {
      const response = await put('editor', 845_000);
      expect(response.body).toMatchObject({
        balanceCents: 845_000,
        balanceUpdatedAt: t.clock.now().toISOString(),
        attentionIgnoredAt: null,
      });
    });

    it('accepts the limits', async () => {
      for (const limit of [MIN_BALANCE_CENTS, 0, MAX_BALANCE_CENTS]) {
        expect((await put('admin', limit)).status).toBe(200);
        expect((await read()).balanceCents).toBe(limit);
      }
    });

    it.each<[string, object, Record<string, string>]>([
      ['nothing', {}, { balanceCents: 'IS_INT' }],
      ['null', { balanceCents: null }, { balanceCents: 'IS_INT' }],
      ['a text', { balanceCents: '1' }, { balanceCents: 'IS_INT' }],
      ['half a cent', { balanceCents: 1.5 }, { balanceCents: 'IS_INT' }],
      ['too much', { balanceCents: MAX_BALANCE_CENTS + 1 }, { balanceCents: 'MAX' }],
      ['too little', { balanceCents: MIN_BALANCE_CENTS - 1 }, { balanceCents: 'MIN' }],
      ['a name', { balanceCents: 1, name: 'Neu' }, { name: 'UNKNOWN_FIELD' }],
    ])('refuses %s', async (_, values, errors) => {
      const before = await read();
      const response = await call('admin', 'put', `${id}/balance`, values);
      expect(response.status).toBe(400);
      expect(codesOf(response)).toEqual(errors);
      expect(await read()).toEqual(before);
    });

    checkMatrix('put', '/balance', { balanceCents: 100 }, BALANCE_ROWS);
  });

  describe('POST /api/accounts/:id/attention/ignore', () => {
    const ignore = () => call('editor', 'post', `${id}/attention/ignore`);

    it('stores the time and nothing else', async () => {
      id = await seed((hid = await t.household()), { attentionIgnoredAt: null });
      const before = await read();
      const response = await ignore();
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ attentionIgnoredAt: t.clock.now().toISOString() });
      expect(await read()).toEqual({ ...before, attentionIgnoredAt: t.clock.now() });
    });

    it('changes nothing while the reminder is ignored, and starts again after 30 days', async () => {
      const day = 24 * 60 * 60 * 1000;
      const ago = (ms: number) => new Date(t.clock.now().getTime() - ms);
      for (const [ignoredAt, expected] of [
        [ago(30 * day), ago(30 * day)],
        [ago(30 * day + 1), t.clock.now()],
      ] as const) {
        id = await seed((hid = await t.household()), { attentionIgnoredAt: ignoredAt });
        expect((await ignore()).status).toBe(200);
        const second = await ignore();
        expect(second.status).toBe(200);
        expect(second.body).toMatchObject({ attentionIgnoredAt: expected.toISOString() });
        expect((await read()).attentionIgnoredAt).toEqual(expected);
      }
    });

    checkMatrix('post', '/attention/ignore', undefined, BALANCE_ROWS);
  });

  describe('DELETE /api/accounts/:id', () => {
    it('deletes the account and nothing else; its name is free again', async () => {
      const other = await seedAccount(t.app, hid, { name: 'Girokonto' });
      const foreign = await t.household();
      await seed(foreign);
      const response = await call('editor', 'delete', id);
      expect(response.status).toBe(204);
      expect(response.body).toEqual({});
      expect((await t.stored(hid)).map((account) => account.id)).toEqual([other]);
      expect(await t.stored(foreign)).toHaveLength(1);

      expect((await call('editor', 'delete', id)).status).toBe(404);
      expect((await call('admin', 'patch', other, { name: 'Tagesgeld' })).status).toBe(200);
    });

    checkMatrix('delete', '', undefined, [
      ['admin', false, true, 204],
      ['admin', false, false, 204],
      ['editor', false, true, 403],
      ['editor', true, true, 204],
      ['editor', true, false, 404],
      ['viewer', false, true, 403],
      ['viewer', true, true, 204],
      ['viewer', true, false, 404],
    ]);
  });
});
