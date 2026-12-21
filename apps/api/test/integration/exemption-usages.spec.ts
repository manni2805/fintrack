import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import { ExemptionTestApp, type ExemptionUser } from './exemption-support.js';
import { householdLock, whileLocked } from './locks.js';
import { seedAccount } from './support.js';

const NOW = new Date('2026-12-14T09:00:00.000Z');

/** Recording and reading the usages of an exemption order (S10, S12, B13). */
describe('exemption usages', () => {
  const t = new ExemptionTestApp();
  let yearId: string;
  let orderId: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    t.clock.set(NOW);
    await t.clearExemption();
    yearId = await t.createYear();
    orderId = await t.createOrder(yearId, { amountCents: 50_000 });
  });

  const create = (values: object = {}, user: ExemptionUser = 'manager', order = orderId) =>
    t
      .send(user, 'post', `/exemption-orders/${order}/usages`)
      .send({ id: t.newId(), amountCents: 1_000, usageDate: '2026-03-31', ...values });
  const list = (query = '', user: ExemptionUser = 'manager', year = yearId) =>
    t.send(user, 'get', `/exemption-years/${year}/usages${query}`);
  const read = (id: string, user: ExemptionUser = 'manager') =>
    t.send(user, 'get', `/exemption-usages/${id}`);
  const expectProblem = (response: Response, status: number, code: string) => {
    expect([response.status, response.body.code]).toEqual([status, code]);
  };
  const fieldCodes = (response: Response) =>
    Object.fromEntries(
      Object.entries(response.body.errors as Record<string, { code: string }>).map(
        ([field, error]) => [field, error.code],
      ),
    );
  const stored = async (order = orderId) =>
    (await t.dataSource.query(
      `SELECT amount_cents::int AS amount_cents, usage_date::text, note, account_id, created_by
         FROM exemption_usage WHERE order_id = $1 ORDER BY created_at, id`,
      [order],
    )) as Record<string, unknown>[];
  /** Creates usages one millisecond apart, so their order never depends on chance. */
  const createAll = async (values: object[], order = orderId) => {
    const ids: string[] = [];
    for (const value of values) {
      t.clock.advance(1);
      const response = await create(value, 'manager', order);
      expect(response.status).toBe(201);
      ids.push(response.body.id as string);
    }
    return ids;
  };

  describe('POST /api/exemption-orders/:id/usages', () => {
    it('records a usage with a note and an account', async () => {
      const accountId = await seedAccount(t.app, t.hid());
      const id = t.newId();
      const response = await create({
        id,
        amountCents: 21_135,
        usageDate: '2026-09-30',
        note: '  Zinsen Q3  ',
        accountId,
      });
      expect(response.status).toBe(201);
      expect(response.body).toEqual({
        id,
        householdId: t.hid(),
        orderId,
        amountCents: 21_135,
        usageDate: '2026-09-30',
        note: 'Zinsen Q3',
        accountId,
        createdAt: NOW.toISOString(),
      });
      expect(await stored()).toEqual([
        {
          amount_cents: 21_135,
          usage_date: '2026-09-30',
          note: 'Zinsen Q3',
          account_id: accountId,
          created_by: t.users.manager.id,
        },
      ]);
    });

    it('records a usage without a note and an account; a blank note is none', async () => {
      const response = await create({ note: '   ' });
      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({ note: null, accountId: null });
    });

    it('uses the whole order and not a cent more', async () => {
      await createAll([{ amountCents: 30_000 }]);
      const over = await create({ amountCents: 20_001 });
      expectProblem(over, 422, ErrorCode.EXEMPTION_ORDER_EXCEEDED);
      expect(over.body.params).toEqual({ orderCents: 50_000, usedCents: 30_000 });
      expect((await create({ amountCents: 20_000 })).status).toBe(201);
      expect(await stored()).toHaveLength(2);
    });

    it('answers a repeated request with the stored usage and refuses another use of the id', async () => {
      const id = t.newId();
      expect((await create({ id, note: 'Zinsen' })).status).toBe(201);
      const again = await create({ id, note: 'Zinsen ' });
      expect(again.status).toBe(200);
      expect(again.body.id).toBe(id);
      expectProblem(
        await create({ id, note: 'Zinsen', amountCents: 2 }),
        409,
        ErrorCode.ID_CONFLICT,
      );
      expectProblem(
        await create({ id, note: 'Zinsen', usageDate: '2026-04-01' }),
        409,
        ErrorCode.ID_CONFLICT,
      );
      const otherOrder = await t.createOrder(yearId, { bankKey: 'dkb', amountCents: 100 });
      expectProblem(
        await create({ id, note: 'Zinsen' }, 'manager', otherOrder),
        409,
        ErrorCode.ID_CONFLICT,
      );
      expect(await stored()).toHaveLength(1);
    });

    it('refuses the id of a usage in another household', async () => {
      const strangerYear = await t.createYear('stranger');
      const strangerOrder = await t.createOrder(strangerYear, {}, 'stranger');
      const foreign = await create({}, 'stranger', strangerOrder);
      expect(foreign.status).toBe(201);
      expectProblem(await create({ id: foreign.body.id }), 409, ErrorCode.ID_CONFLICT);
      expect(await stored()).toEqual([]);
    });

    it('takes a day of the tax year up to today in Europe/Berlin', async () => {
      // 15 December 2026, 00:30 in Berlin, still the 14th in UTC. (The turn of the year is a unit
      // test: a jump of two weeks would end the sessions.)
      t.clock.set(new Date('2026-12-14T23:30:00Z'));
      expect((await create({ usageDate: '2026-12-15' })).status).toBe(201);
      expect((await create({ usageDate: '2026-01-01' })).status).toBe(201);
      expectProblem(await create({ usageDate: '2026-12-16' }), 400, ErrorCode.VALIDATION_FAILED);
    });

    it.each<[string, object, Record<string, string>]>([
      [
        'a day of another tax year',
        { usageDate: '2025-12-31' },
        { usageDate: 'USAGE_DATE_OUTSIDE_TAX_YEAR' },
      ],
      ['a day after today', { usageDate: '2026-12-15' }, { usageDate: 'DATE_IN_FUTURE' }],
      ['no date', { usageDate: undefined }, { usageDate: 'IS_DATE_STRING' }],
      ['a date that does not exist', { usageDate: '2026-02-30' }, { usageDate: 'IS_DATE_STRING' }],
      ['an amount of 0', { amountCents: 0 }, { amountCents: 'MIN' }],
      ['an amount above the database', { amountCents: 100_000_000_000 }, { amountCents: 'MAX' }],
      ['a fraction of a cent', { amountCents: 1.5 }, { amountCents: 'IS_INT' }],
      ['a note of 141 characters', { note: 'x'.repeat(141) }, { note: 'MAX_LENGTH' }],
      ['a note of two lines', { note: 'Zinsen\nQ3' }, { note: 'MATCHES' }],
      ['an account that is no UUID', { accountId: 'konto' }, { accountId: 'IS_UUID' }],
      ['an unknown account', { accountId: randomUUID() }, { accountId: 'ACCOUNT_UNKNOWN' }],
      ['an id of version 4', { id: randomUUID() }, { id: 'IS_UUID' }],
      [
        'an old id',
        { id: uuidv7(new Date('2026-12-13T08:59:59Z')) },
        { id: 'CLIENT_ID_OUT_OF_WINDOW' },
      ],
      ['an order of the server', { orderId: randomUUID() }, { orderId: 'UNKNOWN_FIELD' }],
    ])('refuses %s', async (_, values, errors) => {
      const response = await create(values);
      expect(response.status).toBe(400);
      expect(fieldCodes(response)).toEqual(errors);
      if (errors['usageDate'] === 'USAGE_DATE_OUTSIDE_TAX_YEAR') {
        expect(response.body.errors.usageDate.params).toEqual({ taxYear: 2026 });
      }
      expect(await stored()).toEqual([]);
    });

    it('refuses an account of another household, also a shared one', async () => {
      for (const householdId of [t.hid('stranger'), t.sharedHouseholdId]) {
        const accountId = await seedAccount(t.app, householdId);
        expect(fieldCodes(await create({ accountId }))).toEqual({ accountId: 'ACCOUNT_UNKNOWN' });
      }
      expect(await stored()).toEqual([]);
    });

    it('answers 401 without a session', async () => {
      expectProblem(
        await t.anonymous('post', `/exemption-orders/${orderId}/usages`).send({}),
        401,
        ErrorCode.UNAUTHENTICATED,
      );
    });

    it('answers 404 for an order of another household and creates nothing', async () => {
      const strangerYear = await t.createYear('stranger');
      const strangerOrder = await t.createOrder(strangerYear, {}, 'stranger');
      expectProblem(await create({}, 'manager', strangerOrder), 404, ErrorCode.NOT_FOUND);
      // A member of a shared household with the manager.
      expectProblem(await create({}, 'member'), 404, ErrorCode.NOT_FOUND);
      expectProblem(await create({}, 'manager', randomUUID()), 404, ErrorCode.NOT_FOUND);
      expect(await stored(strangerOrder)).toEqual([]);
      expect(await stored()).toEqual([]);
    });

    it('lets exactly one of two usages through that together exceed the order', async () => {
      const responses = await whileLocked(t.dataSource, householdLock(t.hid()), [
        () => create({ amountCents: 30_000 }),
        () => create({ amountCents: 30_000 }),
      ]);
      expect(responses.map((response) => response.status).sort()).toEqual([201, 422]);
      expect(await stored()).toHaveLength(1);
    });
  });

  describe('GET /api/exemption-years/:id/usages', () => {
    it('pages the usages of the year, newest day first, then the newest record', async () => {
      const other = await t.createOrder(yearId, { bankKey: 'dkb', amountCents: 50_000 });
      const [march, june, sameDay] = await createAll([
        { usageDate: '2026-03-31', amountCents: 9_640 },
        { usageDate: '2026-06-30', amountCents: 10_410 },
        { usageDate: '2026-03-31', amountCents: 100 },
      ]);
      const [dividend] = await createAll([{ usageDate: '2026-09-15', amountCents: 4_175 }], other);
      const first = await list('?pageSize=3');
      expect(first.status).toBe(200);
      expect(first.body).toMatchObject({ total: 4, page: 1, pageSize: 3, sumCents: 24_325 });
      expect(first.body.items.map((item: { id: string }) => item.id)).toEqual([
        dividend,
        june,
        sameDay,
      ]);
      expect(first.body.items[0]).toEqual({
        id: dividend,
        householdId: t.hid(),
        orderId: other,
        amountCents: 4_175,
        usageDate: '2026-09-15',
        note: null,
        accountId: null,
        createdAt: expect.any(String),
      });
      const second = await list('?pageSize=3&page=2');
      expect(second.body.items.map((item: { id: string }) => item.id)).toEqual([march]);
      expect(second.body.sumCents).toBe(24_325);
    });

    it('filters by orders and months, any of each', async () => {
      const other = await t.createOrder(yearId, { bankKey: 'dkb' });
      const [march, june] = await createAll([
        { usageDate: '2026-03-31', amountCents: 100 },
        { usageDate: '2026-06-30', amountCents: 200 },
      ]);
      const [otherMarch] = await createAll([{ usageDate: '2026-03-15', amountCents: 400 }], other);
      const ids = (response: Response) =>
        response.body.items.map((item: { id: string }) => item.id);
      expect(ids(await list(`?orderId=${orderId}`))).toEqual([june, march]);
      expect(ids(await list('?month=2026-03'))).toEqual([march, otherMarch]);
      const both = await list(`?orderId=${orderId}&orderId=${other}&month=2026-03&month=2026-06`);
      expect(ids(both)).toEqual([june, march, otherMarch]);
      expect((await list(`?orderId=${other}&month=2026-06`)).body).toMatchObject({
        items: [],
        total: 0,
        sumCents: 0,
      });
    });

    it('answers an empty page for a year without usages', async () => {
      expect((await list()).body).toEqual({
        items: [],
        total: 0,
        page: 1,
        pageSize: 10,
        sumCents: 0,
      });
    });

    it.each<[string, string, Record<string, string>]>([
      ['a month without its year', '?month=03', { month: 'MATCHES' }],
      ['month 13', '?month=2026-13', { month: 'MATCHES' }],
      ['an order that is no UUID', '?orderId=ing', { orderId: 'IS_UUID' }],
      ['page 0', '?page=0', { page: 'MIN' }],
      ['a page of 101', '?pageSize=101', { pageSize: 'MAX' }],
      ['an unknown filter', '?accountId=x', { accountId: 'UNKNOWN_FIELD' }],
    ])('refuses %s', async (_, query, errors) => {
      const response = await list(query);
      expect(response.status).toBe(400);
      expect(fieldCodes(response)).toEqual(errors);
    });

    it('answers 404 for an order of another year or household in the filter', async () => {
      const otherYear = await t.createYear('manager', [t.ownPersons.manager], 2025);
      const otherYearOrder = await t.createOrder(otherYear);
      const strangerOrder = await t.createOrder(await t.createYear('stranger'), {}, 'stranger');
      for (const id of [otherYearOrder, strangerOrder, randomUUID()]) {
        expectProblem(await list(`?orderId=${id}`), 404, ErrorCode.NOT_FOUND);
      }
    });

    it('answers 401 without a session', async () => {
      expectProblem(
        await t.anonymous('get', `/exemption-years/${yearId}/usages`),
        401,
        ErrorCode.UNAUTHENTICATED,
      );
    });

    it('answers 404 for a year of another household', async () => {
      await createAll([{}]);
      const strangerYear = await t.createYear('stranger');
      expectProblem(await list('', 'manager', strangerYear), 404, ErrorCode.NOT_FOUND);
      expectProblem(await list('', 'member'), 404, ErrorCode.NOT_FOUND);
      expectProblem(await list('', 'stranger'), 404, ErrorCode.NOT_FOUND);
    });
  });

  describe('GET /api/exemption-usages/:id', () => {
    it('reads a usage', async () => {
      const created = await create({ note: 'Zinsen Q1' });
      const response = await read(created.body.id);
      expect(response.status).toBe(200);
      expect(response.body).toEqual(created.body);
    });

    it('answers 401 without a session', async () => {
      const [id] = await createAll([{}]);
      expectProblem(
        await t.anonymous('get', `/exemption-usages/${id}`),
        401,
        ErrorCode.UNAUTHENTICATED,
      );
    });

    it('answers 404 for a usage of another household', async () => {
      const [own] = await createAll([{}]);
      const strangerOrder = await t.createOrder(await t.createYear('stranger'), {}, 'stranger');
      const foreign = (await create({}, 'stranger', strangerOrder)).body.id as string;
      for (const [user, id] of [
        ['manager', foreign],
        ['member', own!],
        ['stranger', own!],
        ['manager', randomUUID()],
      ] as const) {
        expectProblem(await read(id, user), 404, ErrorCode.NOT_FOUND);
      }
    });
  });
});
