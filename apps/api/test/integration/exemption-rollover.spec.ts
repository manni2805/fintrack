import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ExemptionTestApp, type ExemptionUser } from './exemption-support.js';

const NOW = new Date('2026-12-14T09:00:00.000Z');

/** Taking the orders over into the next tax year (S09; ADR 0027, point 2). */
describe('POST /api/exemption-years/:id/rollover', () => {
  const t = new ExemptionTestApp();
  let hid: string;
  let me: string;
  let sam: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    t.clock.set(NOW);
    hid = t.hid();
    me = t.ownPersons.manager;
    await t.clearExemption();
    await t.dataSource.query('DELETE FROM person WHERE user_id IS NULL');
    sam = await t.seedPerson(hid, { name: 'Sam' });
  });

  const createYear = async (
    taxYear: number,
    personIds = [me],
    user: ExemptionUser = 'manager',
    householdId = hid,
  ) => {
    const response = await t
      .send(user, 'post', `/households/${householdId}/exemption-years`)
      .send({ id: t.newId(), taxYear, personIds });
    expect(response.status).toBe(201);
    return response.body.id as string;
  };
  const addOrder = async (
    yearId: string,
    bank: object,
    amountCents: number,
    user: ExemptionUser = 'manager',
  ) => {
    const response = await t
      .send(user, 'post', `/exemption-years/${yearId}/orders`)
      .send({ id: t.newId(), ...bank, amountCents });
    expect(response.status).toBe(201);
  };
  const rollover = (id: string, user: ExemptionUser = 'manager') =>
    t.send(user, 'post', `/exemption-years/${id}/rollover`);
  const yearsOf = async (householdId = hid) =>
    (await t.dataSource.query(
      `SELECT y.tax_year, y.rolled_over, count(o.id)::int AS orders
         FROM exemption_year y LEFT JOIN exemption_order o ON o.exemption_year_id = y.id
        WHERE y.household_id = $1 GROUP BY y.id ORDER BY y.tax_year`,
      [householdId],
    )) as { tax_year: number; rolled_over: boolean; orders: number }[];
  const expectProblem = (response: Response, status: number, code: string) => {
    expect([response.status, response.body.code]).toEqual([status, code]);
  };

  it('copies the orders into a new year of the same holder', async () => {
    const id = await createYear(2026, [me, sam]);
    await addOrder(id, { bankKey: 'ing' }, 120_000);
    // Orders of the same millisecond have no order but their random ids.
    t.clock.set(new Date(NOW.getTime() + 1000));
    await addOrder(id, { bankName: 'Sparda' }, 80_000);
    t.clock.set(new Date('2026-12-14T10:00:00.000Z'));
    const response = await rollover(id);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      householdId: hid,
      taxYear: 2027,
      holder: { assessment: 'joint' },
      allowanceCents: 200_000,
      distributedCents: 200_000,
      orderCount: 2,
      rolledOver: false,
      createdAt: '2026-12-14T10:00:00.000Z',
      orders: [
        { bankKey: 'ing', bankName: null, amountCents: 120_000 },
        { bankKey: null, bankName: 'Sparda', amountCents: 80_000 },
      ],
    });
    expect(response.body.id).not.toBe(id);
    const source = await t.send('manager', 'get', `/exemption-years/${id}`);
    expect(response.body.holder).toEqual(source.body.holder);
    expect(source.body).toMatchObject({ rolledOver: true, orderCount: 2 });
    expect(
      await t.dataSource.query(
        `SELECT person_id FROM exemption_year_person WHERE exemption_year_id = $1 ORDER BY person_id`,
        [response.body.id],
      ),
    ).toEqual([me, sam].sort().map((person_id) => ({ person_id })));
  });

  it('never takes the usages over: the next year starts unused', async () => {
    const id = await createYear(2026);
    const order = await t.createOrder(id, { amountCents: 50_000 });
    const usage = await t
      .send('manager', 'post', `/exemption-orders/${order}/usages`)
      .send({ id: t.newId(), amountCents: 41_185, usageDate: '2026-09-30' });
    expect(usage.status).toBe(201);
    const response = await rollover(id);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      distributedCents: 50_000,
      usedCents: 0,
      orders: [{ amountCents: 50_000, usedCents: 0 }],
    });
    expect(
      await t.dataSource.query(
        `SELECT count(*)::int AS count FROM exemption_usage u
           JOIN exemption_order o ON o.id = u.order_id WHERE o.exemption_year_id = $1`,
        [response.body.id],
      ),
    ).toEqual([{ count: 0 }]);
    const source = await t.send('manager', 'get', `/exemption-years/${id}`);
    expect(source.body).toMatchObject({ usedCents: 41_185, orders: [{ usedCents: 41_185 }] });
  });

  it('fills the next year of the holder if it has no orders yet', async () => {
    const id = await createYear(2025);
    await addOrder(id, { bankKey: 'dkb' }, 50_000);
    const next = await createYear(2026);
    const response = await rollover(id);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: next, distributedCents: 50_000, orderCount: 1 });
    expect(await yearsOf()).toEqual([
      { tax_year: 2025, rolled_over: true, orders: 1 },
      { tax_year: 2026, rolled_over: false, orders: 1 },
    ]);
  });

  it('keeps a next year that has orders', async () => {
    const id = await createYear(2025);
    await addOrder(id, { bankKey: 'dkb' }, 50_000);
    const next = await createYear(2026);
    await addOrder(next, { bankKey: 'ing' }, 10_000);
    expectProblem(await rollover(id), 409, ErrorCode.EXEMPTION_YEAR_HAS_ORDERS);
    expect(await yearsOf()).toEqual([
      { tax_year: 2025, rolled_over: false, orders: 1 },
      { tax_year: 2026, rolled_over: false, orders: 1 },
    ]);
  });

  it('refuses a next year in which a person has a year of another holder', async () => {
    const id = await createYear(2025, [me, sam]);
    await createYear(2026, [sam]);
    expectProblem(await rollover(id), 409, ErrorCode.EXEMPTION_YEAR_EXISTS);
    expect(await yearsOf()).toHaveLength(2);
  });

  it('refuses orders that exceed the allowance of the next year', async () => {
    const id = await createYear(2026);
    await addOrder(id, { bankKey: 'ing' }, 80_100);
    // A lower allowance from 2027 on, in this test database only.
    await t.dataSource.query(
      'INSERT INTO exemption_allowance (tax_year, single_cents, joint_cents) VALUES (2027, 50000, 100000)',
    );
    try {
      const response = await rollover(id);
      expectProblem(response, 422, ErrorCode.EXEMPTION_ALLOWANCE_EXCEEDED);
      expect(response.body.params).toEqual({ allowanceCents: 50_000, distributedCents: 80_100 });
      expect(await yearsOf()).toEqual([{ tax_year: 2026, rolled_over: false, orders: 1 }]);
    } finally {
      await t.dataSource.query('DELETE FROM exemption_allowance WHERE tax_year = 2027');
    }
  });

  it.each([
    ['before October', '2026-09-30T21:59:59Z', 2026, 2026],
    ['after October for the year after next', '2026-12-14T09:00:00Z', 2027, 2027],
  ])('refuses a next year that cannot be chosen yet (%s)', async (_, now, taxYear, maxTaxYear) => {
    t.clock.set(new Date('2026-12-14T09:00:00Z'));
    const id = await createYear(taxYear);
    t.clock.set(new Date(now));
    const response = await rollover(id);
    expectProblem(response, 422, ErrorCode.EXEMPTION_TAX_YEAR_OUT_OF_RANGE);
    expect(response.body.params).toEqual({ minTaxYear: 2009, maxTaxYear });
    expect(await yearsOf()).toHaveLength(1);
  });

  it('refuses a body', async () => {
    const id = await createYear(2025);
    const response = await t
      .send('manager', 'post', `/exemption-years/${id}/rollover`)
      .send({ orders: [] });
    expect(response.status).toBe(400);
    expect(response.body.errors).toMatchObject({ orders: { code: 'UNKNOWN_FIELD' } });
  });

  it('answers 401 without a session', async () => {
    const id = await createYear(2025);
    expectProblem(
      await t.anonymous('post', `/exemption-years/${id}/rollover`),
      401,
      ErrorCode.UNAUTHENTICATED,
    );
  });

  it('answers 404 for a year of another household and creates nothing', async () => {
    const foreign = await createYear(2025, [t.ownPersons.stranger], 'stranger', t.hid('stranger'));
    const own = await createYear(2025);
    expectProblem(await rollover(foreign), 404, ErrorCode.NOT_FOUND);
    expectProblem(await rollover(own, 'member'), 404, ErrorCode.NOT_FOUND);
    expectProblem(await rollover(randomUUID()), 404, ErrorCode.NOT_FOUND);
    expect(await yearsOf(t.hid('stranger'))).toHaveLength(1);
    expect(await yearsOf()).toHaveLength(1);
  });
});
