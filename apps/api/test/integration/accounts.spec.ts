import { randomUUID } from 'node:crypto';
import {
  ACCOUNTS_PER_HOUSEHOLD,
  type AccountCreateRequest,
  ErrorCode,
  MAX_BALANCE_CENTS,
  MIN_BALANCE_CENTS,
} from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import { AccountsTestApp, type Person } from './account-support.js';
import { SAME_ORIGIN, captureLogs, seedAccount } from './support.js';

const HOUR = 60 * 60 * 1000;

describe('accounts of a household (S06, B09)', () => {
  const t = new AccountsTestApp();
  let hid: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
  });

  const body = (values: Partial<AccountCreateRequest> = {}): AccountCreateRequest => ({
    id: uuidv7(t.clock.now()),
    name: 'Girokonto',
    type: 'checking',
    ...values,
  });
  const create = (person: Person, values: object, householdId = hid) =>
    t.send(person, 'post', `/households/${householdId}/accounts`).send(values);
  const list = (person: Person, householdId = hid) =>
    t.send(person, 'get', `/households/${householdId}/accounts`);

  describe('POST /api/households/:hid/accounts', () => {
    it('answers with the stored household id, however the path spells it', async () => {
      const sent = body();
      for (const status of [201, 200]) {
        const response = await create('editor', sent, hid.toUpperCase());
        expect(response.status).toBe(status);
        expect(response.body).toMatchObject({ householdId: hid });
      }
    });

    it('creates an account that belongs to its creator', async () => {
      const sent = body({
        name: '  Tagesgeld ',
        type: 'savings',
        bankKey: 'ing',
        balanceCents: -5,
      });
      const response = await create('editor', sent);
      expect(response.status).toBe(201);
      const now = t.clock.now();
      expect(response.body).toEqual({
        id: sent.id,
        householdId: hid,
        name: 'Tagesgeld',
        type: 'savings',
        bankKey: 'ing',
        bankName: null,
        balanceCents: -5,
        balanceUpdatedAt: now.toISOString(),
        attentionIgnoredAt: null,
        ownedByMe: true,
        createdAt: now.toISOString(),
      });
      expect(await t.stored(hid)).toEqual([
        {
          id: sent.id,
          householdId: hid,
          ownerId: t.users.editor.id,
          name: 'Tagesgeld',
          type: 'savings',
          bankKey: 'ing',
          bankName: null,
          balanceCents: -5,
          balanceUpdatedAt: now,
          attentionIgnoredAt: null,
          createdBy: t.users.editor.id,
          createdAt: now,
        },
      ]);
    });

    it('needs only id, name and type; the balance is 0 then', async () => {
      const response = await create('admin', body());
      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({ balanceCents: 0, bankKey: null, bankName: null });
    });

    it('works in the private household', async () => {
      const response = await create('viewer', body(), t.users.viewer.householdId);
      expect(response.status).toBe(201);
    });

    it.each<[string, object, Record<string, string>]>([
      [
        'no fields',
        { id: undefined, name: undefined, type: undefined },
        { id: 'IS_UUID', name: 'IS_NOT_EMPTY', type: 'IS_IN' },
      ],
      ['a blank name', { name: '  ' }, { name: 'IS_NOT_EMPTY' }],
      ['a name of 61 characters', { name: 'x'.repeat(61) }, { name: 'MAX_LENGTH' }],
      [
        'a name of 61 code points that validator.js counts as 60',
        { name: `${'x'.repeat(59)}\u2764\uFE0F` },
        { name: 'MAX_LENGTH' },
      ],
      ['a name with a NUL', { name: 'Giro\u0000konto' }, { name: 'MATCHES' }],
      ['an unknown type', { type: 'giro' }, { type: 'IS_IN' }],
      ['an unknown bank', { bankKey: 'my-bank' }, { bankKey: 'IS_IN' }],
      ['an empty bank name', { bankName: ' ' }, { bankName: 'IS_NOT_EMPTY' }],
      ['a bank name of 61 characters', { bankName: 'x'.repeat(61) }, { bankName: 'MAX_LENGTH' }],
      [
        'a bank name of 61 code points that validator.js counts as 60',
        { bankName: `${'x'.repeat(59)}\u2764\uFE0F` },
        { bankName: 'MAX_LENGTH' },
      ],
      ['two banks', { bankKey: 'ing', bankName: 'Meine Bank' }, { bankName: 'BANK_KEY_AND_NAME' }],
      ['half a cent', { balanceCents: 0.5 }, { balanceCents: 'IS_INT' }],
      ['a balance as text', { balanceCents: '100' }, { balanceCents: 'IS_INT' }],
      ['no balance', { balanceCents: null }, { balanceCents: 'IS_INT' }],
      ['too much', { balanceCents: MAX_BALANCE_CENTS + 1 }, { balanceCents: 'MAX' }],
      ['too little', { balanceCents: MIN_BALANCE_CENTS - 1 }, { balanceCents: 'MIN' }],
      ['an id of version 4', { id: randomUUID() }, { id: 'IS_UUID' }],
      [
        'an old id',
        { id: uuidv7(new Date('2026-12-13T08:59:59Z')) },
        { id: 'CLIENT_ID_OUT_OF_WINDOW' },
      ],
      [
        'fields of the server',
        { ownerId: randomUUID(), householdId: randomUUID() },
        { householdId: 'UNKNOWN_FIELD', ownerId: 'UNKNOWN_FIELD' },
      ],
    ])('refuses %s', async (_, values, errors) => {
      const response = await create('admin', { ...body(), ...values });
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: ErrorCode.VALIDATION_FAILED });
      const { errors: received } = response.body as { errors: Record<string, { code: string }> };
      expect(Object.fromEntries(Object.entries(received).map(([k, v]) => [k, v.code]))).toEqual(
        errors,
      );
      expect(await t.stored(hid)).toEqual([]);
    });

    it('accepts the limits of the balance and ids from 24 hours around', async () => {
      const { clock } = t;
      for (const values of [
        {
          balanceCents: MAX_BALANCE_CENTS,
          id: uuidv7(new Date(clock.now().getTime() - 24 * HOUR)),
        },
        {
          balanceCents: MIN_BALANCE_CENTS,
          id: uuidv7(new Date(clock.now().getTime() + 24 * HOUR)),
        },
      ]) {
        const response = await create(
          'admin',
          body({ ...values, name: `K ${values.balanceCents}` }),
        );
        expect(response.status).toBe(201);
        expect(response.body).toMatchObject({ balanceCents: values.balanceCents });
      }
    });

    it('refuses a name of the household, without regard to case', async () => {
      await create('admin', body({ name: 'Girokonto' }));
      const response = await create('editor', body({ name: ' GIROKONTO' }));
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: { name: { code: 'ACCOUNT_NAME_TAKEN', params: {} } },
      });
      expect(await t.stored(hid)).toHaveLength(1);
      expect((await create('admin', body(), t.users.admin.householdId)).status).toBe(201);
    });

    it('answers a repeated request with the stored account', async () => {
      const sent = body({ bankName: ' Meine Bank ', balanceCents: 100 });
      const first = await create('editor', sent);
      t.clock.advance(1000);
      const again = await create('editor', sent);
      expect(again.status).toBe(200);
      expect(again.body).toEqual(first.body);
      expect(await t.stored(hid)).toHaveLength(1);
    });

    it.each<[string, Person, object]>([
      ['another name', 'editor', { name: 'Anders' }],
      ['another type', 'editor', { type: 'cash' }],
      ['another bank', 'editor', { bankKey: 'dkb' }],
      ['another balance', 'editor', { balanceCents: 1 }],
      ['another user', 'admin', {}],
    ])('refuses to reuse an id with %s', async (_, person, values) => {
      const sent = body();
      await create('editor', sent);
      const before = await t.stored(hid);
      const response = await create(person, { ...sent, ...values });
      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        code: ErrorCode.ID_CONFLICT,
        params: {},
      });
      expect(await t.stored(hid)).toEqual(before);
    });

    it('refuses an id of another household with the same answer', async () => {
      const foreign = await seedAccount(t.app, t.users.stranger.householdId, {
        ownerId: t.users.stranger.id,
        name: 'Girokonto',
      });
      const response = await create('editor', body({ id: foreign }));
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: ErrorCode.ID_CONFLICT, params: {} });
      expect(await t.stored(hid)).toEqual([]);
    });

    it('stops at 100 accounts', async () => {
      const sent = body({ name: 'Nummer 100' });
      for (let i = 1; i < ACCOUNTS_PER_HOUSEHOLD; i++) await seedAccount(t.app, hid);
      expect((await create('editor', sent)).status).toBe(201);
      const response = await create('editor', body({ name: 'Nummer 101' }));
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({
        code: ErrorCode.ACCOUNT_LIMIT_REACHED,
        params: { limit: 100 },
      });
      expect((await create('editor', sent)).status).toBe(200);
      expect(await t.stored(hid)).toHaveLength(100);
    });

    it.each<[Person, boolean, number]>([
      ['admin', true, 201],
      ['admin', false, 201],
      ['editor', true, 201],
      ['editor', false, 404],
      ['viewer', true, 403],
      ['viewer', false, 404],
      ['stranger', true, 404],
    ])('answers %s with shared balances %s: %i', async (person, balances, status) => {
      const household = await t.household({ balances });
      const response = await create(person, body(), household);
      expect(response.status).toBe(status);
      expect(await t.stored(household)).toHaveLength(status === 201 ? 1 : 0);
    });

    it('needs a session and the CSRF token', async () => {
      const path = `/api/households/${hid}/accounts`;
      expect((await request(t.server).post(path).set(SAME_ORIGIN).send(body())).status).toBe(401);
      const forged = await create('admin', body()).set('X-CSRF-Token', 'forged');
      expect(forged.status).toBe(403);
      expect(forged.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
      expect(await t.stored(hid)).toEqual([]);
    });

    it('logs neither names nor amounts', async () => {
      const logs = await captureLogs(async () => {
        await create('editor', body({ name: 'Geheimkonto', balanceCents: 7_654_321 }));
        await create('editor', body({ name: 'Geheimkonto', balanceCents: 7_654_321 }));
      });
      expect(logs).toContain('/api/households/:hid/accounts');
      expect(logs).not.toMatch(/geheimkonto|7654321/i);
    });
  });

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
