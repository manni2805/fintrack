import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import { ExemptionTestApp, type ExemptionUser } from './exemption-support.js';
import { householdLock, whileLocked } from './locks.js';

const NOW = new Date('2026-12-14T09:00:00.000Z');

/** The exemption orders of a year (S09, B12; ADR 0027, points 3 and 4). */
describe('exemption orders', () => {
  const t = new ExemptionTestApp();
  let hid: string;
  let yearId: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    t.clock.set(NOW);
    hid = t.hid();
    await t.clearExemption();
    yearId = await createYear('manager', hid, [t.ownPersons.manager]);
  });

  const createYear = async (user: ExemptionUser, householdId: string, personIds: string[]) => {
    const response = await t
      .send(user, 'post', `/households/${householdId}/exemption-years`)
      .send({ id: t.newId(), taxYear: 2026, personIds });
    expect(response.status).toBe(201);
    return response.body.id as string;
  };
  /** Creates orders one millisecond apart, so their order never depends on their random ids. */
  const create = (values: object, user: ExemptionUser = 'manager', year = yearId) => {
    t.clock.advance(1);
    return t
      .send(user, 'post', `/exemption-years/${year}/orders`)
      .send({ id: t.newId(), bankKey: 'ing', amountCents: 40_000, ...values });
  };
  const read = (id: string, user: ExemptionUser = 'manager') =>
    t.send(user, 'get', `/exemption-orders/${id}`);
  const update = (id: string, values: object, user: ExemptionUser = 'manager') =>
    t.send(user, 'patch', `/exemption-orders/${id}`).send(values);
  const remove = (id: string, user: ExemptionUser = 'manager') =>
    t.send(user, 'delete', `/exemption-orders/${id}`);
  const expectProblem = (response: Response, status: number, code: string) => {
    expect([response.status, response.body.code]).toEqual([status, code]);
  };
  const fieldCodes = (response: Response) =>
    Object.fromEntries(
      Object.entries(response.body.errors as Record<string, { code: string }>).map(
        ([field, error]) => [field, error.code],
      ),
    );
  const stored = async (year = yearId) =>
    (await t.dataSource.query(
      `SELECT bank_key, bank_name, amount_cents::int AS amount_cents FROM exemption_order
        WHERE exemption_year_id = $1 ORDER BY created_at, id`,
      [year],
    )) as { bank_key: string | null; bank_name: string | null; amount_cents: number }[];

  describe('POST /api/exemption-years/:id/orders', () => {
    it('creates an order at a bank of the catalogue or an own bank', async () => {
      const id = t.newId();
      const response = await create({ id });
      expect(response.status).toBe(201);
      expect(response.body).toEqual({
        id,
        householdId: hid,
        exemptionYearId: yearId,
        bankKey: 'ing',
        bankName: null,
        amountCents: 40_000,
        usedCents: 0,
        createdAt: t.clock.now().toISOString(),
      });
      const own = await create({ bankKey: undefined, bankName: '  Kreissparkasse  ' });
      expect(own.status).toBe(201);
      expect(own.body).toMatchObject({ bankKey: null, bankName: 'Kreissparkasse' });
      const year = await t.send('manager', 'get', `/exemption-years/${yearId}`);
      expect(year.body).toMatchObject({ distributedCents: 80_000, orderCount: 2 });
    });

    it('distributes the whole allowance and not a cent more', async () => {
      expect((await create({ amountCents: 60_000 })).status).toBe(201);
      const over = await create({ bankKey: 'dkb', amountCents: 40_001 });
      expectProblem(over, 422, ErrorCode.EXEMPTION_ALLOWANCE_EXCEEDED);
      expect(over.body.params).toEqual({ allowanceCents: 100_000, distributedCents: 100_001 });
      expect((await create({ bankKey: 'dkb', amountCents: 40_000 })).status).toBe(201);
      expect(await stored()).toHaveLength(2);
    });

    it('answers a repeated request with the stored order and refuses another use of the id', async () => {
      const id = t.newId();
      expect((await create({ id })).status).toBe(201);
      const again = await create({ id, bankName: null });
      expect(again.status).toBe(200);
      expect(again.body.id).toBe(id);
      expectProblem(await create({ id, amountCents: 1 }), 409, ErrorCode.ID_CONFLICT);
      expectProblem(await create({ id, bankKey: 'dkb' }), 409, ErrorCode.ID_CONFLICT);
      expect(await stored()).toHaveLength(1);
    });

    it('refuses the id of an order in another household', async () => {
      const strangerYear = await createYear('stranger', t.hid('stranger'), [t.ownPersons.stranger]);
      const foreign = await create({}, 'stranger', strangerYear);
      expect(foreign.status).toBe(201);
      expectProblem(await create({ id: foreign.body.id }), 409, ErrorCode.ID_CONFLICT);
      expect(await stored()).toEqual([]);
    });

    it('takes a bank once per year, own names in any case', async () => {
      expect((await create({ amountCents: 100 })).status).toBe(201);
      expectProblem(await create({ amountCents: 100 }), 409, ErrorCode.EXEMPTION_BANK_TAKEN);
      expect(
        (await create({ bankKey: null, bankName: 'Volksbank Mitte', amountCents: 100 })).status,
      ).toBe(201);
      expectProblem(
        await create({ bankKey: null, bankName: 'VOLKSBANK MITTE', amountCents: 100 }),
        409,
        ErrorCode.EXEMPTION_BANK_TAKEN,
      );
      expect(await stored()).toHaveLength(2);
    });

    it.each<[string, object, Record<string, string>]>([
      ['no bank', { bankKey: undefined }, { bankKey: 'IS_NOT_EMPTY' }],
      ['two banks', { bankName: 'Eigene Bank' }, { bankName: 'BANK_KEY_AND_NAME' }],
      ['an unknown bank', { bankKey: 'my-bank' }, { bankKey: 'IS_IN' }],
      ['a blank bank name', { bankKey: undefined, bankName: '   ' }, { bankName: 'IS_NOT_EMPTY' }],
      [
        'a long bank name',
        { bankKey: undefined, bankName: 'x'.repeat(61) },
        { bankName: 'MAX_LENGTH' },
      ],
      ['an amount of 0', { amountCents: 0 }, { amountCents: 'MIN' }],
      ['a fraction of a cent', { amountCents: 1.5 }, { amountCents: 'IS_INT' }],
      ['no amount', { amountCents: undefined }, { amountCents: 'IS_INT' }],
      ['an id of version 4', { id: randomUUID() }, { id: 'IS_UUID' }],
      [
        'an old id',
        { id: uuidv7(new Date('2026-12-13T08:59:59Z')) },
        { id: 'CLIENT_ID_OUT_OF_WINDOW' },
      ],
      [
        'a year of the server',
        { exemptionYearId: randomUUID() },
        { exemptionYearId: 'UNKNOWN_FIELD' },
      ],
    ])('refuses %s', async (_, values, errors) => {
      const response = await create(values);
      expect(response.status).toBe(400);
      expect(fieldCodes(response)).toEqual(errors);
      expect(await stored()).toEqual([]);
    });

    it('answers 401 without a session', async () => {
      expectProblem(
        await t.anonymous('post', `/exemption-years/${yearId}/orders`).send({}),
        401,
        ErrorCode.UNAUTHENTICATED,
      );
    });

    it('answers 404 for a year of another household and creates nothing', async () => {
      const strangerYear = await createYear('stranger', t.hid('stranger'), [t.ownPersons.stranger]);
      expectProblem(await create({}, 'manager', strangerYear), 404, ErrorCode.NOT_FOUND);
      expectProblem(await create({}, 'member'), 404, ErrorCode.NOT_FOUND);
      expectProblem(await create({}, 'manager', randomUUID()), 404, ErrorCode.NOT_FOUND);
      expect(await stored(strangerYear)).toEqual([]);
      expect(await stored()).toEqual([]);
    });

    it('lets exactly one of two orders through that together exceed the allowance', async () => {
      const responses = await whileLocked(t.dataSource, householdLock(hid), [
        () => create({ bankKey: 'ing', amountCents: 60_000 }),
        () => create({ bankKey: 'dkb', amountCents: 60_000 }),
      ]);
      expect(responses.map((response) => response.status).sort()).toEqual([201, 422]);
      expect(await stored()).toHaveLength(1);
    });
  });

  describe('GET, PATCH and DELETE /api/exemption-orders/:id', () => {
    it('reads an order', async () => {
      const created = await create({});
      const response = await read(created.body.id);
      expect(response.status).toBe(200);
      expect(response.body).toEqual(created.body);
    });

    it('changes the amount and the bank', async () => {
      const id = (await create({})).body.id as string;
      const amount = await update(id, { amountCents: 100_000 });
      expect(amount.status).toBe(200);
      expect(amount.body).toMatchObject({ id, bankKey: 'ing', amountCents: 100_000 });
      const own = await update(id, { bankKey: null, bankName: 'Sparda' });
      expect(own.status).toBe(200);
      expect(own.body).toMatchObject({ bankKey: null, bankName: 'Sparda', amountCents: 100_000 });
      expect(await stored()).toEqual([
        { bank_key: null, bank_name: 'Sparda', amount_cents: 100_000 },
      ]);
    });

    it('keeps the sum within the allowance', async () => {
      const id = (await create({ amountCents: 50_000 })).body.id as string;
      await create({ bankKey: 'dkb', amountCents: 50_000 });
      const response = await update(id, { amountCents: 50_001 });
      expectProblem(response, 422, ErrorCode.EXEMPTION_ALLOWANCE_EXCEEDED);
      expect(response.body.params).toEqual({ allowanceCents: 100_000, distributedCents: 100_001 });
      expect((await stored())[0]?.amount_cents).toBe(50_000);
    });

    it('refuses a bank that the year has already', async () => {
      const id = (await create({ amountCents: 100 })).body.id as string;
      await create({ bankKey: 'dkb', amountCents: 100 });
      expectProblem(await update(id, { bankKey: 'dkb' }), 409, ErrorCode.EXEMPTION_BANK_TAKEN);
    });

    it.each<[string, object, Record<string, string>]>([
      ['two banks', { bankName: 'Eigene Bank' }, { bankName: 'BANK_KEY_AND_NAME' }],
      ['no bank', { bankKey: null }, { bankKey: 'IS_NOT_EMPTY' }],
      ['an amount of 0', { amountCents: 0 }, { amountCents: 'MIN' }],
      ['an amount of null', { amountCents: null }, { amountCents: 'IS_INT' }],
      ['another year', { exemptionYearId: randomUUID() }, { exemptionYearId: 'UNKNOWN_FIELD' }],
    ])('refuses %s', async (_, values, errors) => {
      const id = (await create({})).body.id as string;
      const response = await update(id, values);
      expect(response.status).toBe(400);
      expect(fieldCodes(response)).toEqual(errors);
    });

    it('deletes an order for good', async () => {
      const id = (await create({})).body.id as string;
      expect((await remove(id)).status).toBe(204);
      expect(await stored()).toEqual([]);
      expectProblem(await read(id), 404, ErrorCode.NOT_FOUND);
    });

    it('answers 401 without a session', async () => {
      const id = (await create({})).body.id as string;
      for (const method of ['get', 'patch', 'delete'] as const) {
        expectProblem(
          await t.anonymous(method, `/exemption-orders/${id}`),
          401,
          ErrorCode.UNAUTHENTICATED,
        );
      }
    });

    it('answers 404 for an order of another household and changes nothing', async () => {
      const strangerYear = await createYear('stranger', t.hid('stranger'), [t.ownPersons.stranger]);
      const foreign = (await create({}, 'stranger', strangerYear)).body.id as string;
      const own = (await create({})).body.id as string;
      for (const [user, id] of [
        ['manager', foreign],
        ['member', own],
        ['manager', randomUUID()],
      ] as const) {
        expectProblem(await read(id, user), 404, ErrorCode.NOT_FOUND);
        expectProblem(await update(id, { amountCents: 1 }, user), 404, ErrorCode.NOT_FOUND);
        expectProblem(await remove(id, user), 404, ErrorCode.NOT_FOUND);
      }
      expect(await stored(strangerYear)).toHaveLength(1);
      expect(await stored()).toHaveLength(1);
    });
  });

  describe('orders with usages', () => {
    /** Records usages one millisecond apart, so their order never depends on chance. */
    const use = async (orderId: string, ...amounts: number[]) => {
      const ids: string[] = [];
      for (const amountCents of amounts) {
        t.clock.advance(1);
        const response = await t
          .send('manager', 'post', `/exemption-orders/${orderId}/usages`)
          .send({ id: t.newId(), amountCents, usageDate: '2026-06-30' });
        expect(response.status).toBe(201);
        ids.push(response.body.id as string);
      }
      return ids;
    };
    const removeUsage = async (id: string) => {
      expect((await t.send('manager', 'delete', `/exemption-usages/${id}`)).status).toBe(204);
    };
    const usages = async (orderId: string) =>
      (await t.dataSource.query('SELECT id FROM exemption_usage WHERE order_id = $1', [
        orderId,
      ])) as unknown[];

    it('reads the used sum of the active usages with the order and the year', async () => {
      const id = (await create({ amountCents: 50_000 })).body.id as string;
      const other = (await create({ bankKey: 'dkb', amountCents: 30_000 })).body.id as string;
      const [, deleted] = await use(id, 10_000, 5_000);
      await use(other, 2_500);
      await removeUsage(deleted!);
      expect((await read(id)).body).toMatchObject({ amountCents: 50_000, usedCents: 10_000 });
      const year = await t.send('manager', 'get', `/exemption-years/${yearId}`);
      expect(year.body).toMatchObject({
        distributedCents: 80_000,
        usedCents: 12_500,
        orders: [
          { id, usedCents: 10_000 },
          { id: other, usedCents: 2_500 },
        ],
      });
      const years = await t.send('manager', 'get', `/households/${hid}/exemption-years`);
      expect(years.body).toMatchObject([{ id: yearId, usedCents: 12_500 }]);
      expect((await update(id, { bankKey: 'comdirect' })).body.usedCents).toBe(10_000);
    });

    it('lowers an order down to its used sum, not below', async () => {
      const id = (await create({ amountCents: 50_000 })).body.id as string;
      await use(id, 20_000, 10_000);
      const below = await update(id, { amountCents: 29_999 });
      expectProblem(below, 422, ErrorCode.EXEMPTION_ORDER_BELOW_USAGE);
      expect(below.body.params).toEqual({ usedCents: 30_000 });
      expect((await stored())[0]?.amount_cents).toBe(50_000);
      const exact = await update(id, { amountCents: 30_000 });
      expect(exact.status).toBe(200);
      expect(exact.body).toMatchObject({ amountCents: 30_000, usedCents: 30_000 });
    });

    it('deletes an order only without active usages, and its deleted usages with it', async () => {
      const id = (await create({})).body.id as string;
      const [first, second] = await use(id, 100, 200);
      await removeUsage(first!);
      expectProblem(await remove(id), 409, ErrorCode.EXEMPTION_ORDER_HAS_USAGES);
      expect(await stored()).toHaveLength(1);
      await removeUsage(second!);
      expect((await remove(id)).status).toBe(204);
      expect(await stored()).toEqual([]);
      expect(await usages(id)).toEqual([]);
    });
  });
});
