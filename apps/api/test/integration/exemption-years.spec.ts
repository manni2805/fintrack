import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AccountRemoval } from '../../src/account/account-removal.service.js';
import { uuidv7 } from '../../src/common/uuid.js';
import { ExemptionTestApp, type ExemptionUser } from './exemption-support.js';
import { seedUser } from './support.js';

const NOW = new Date('2026-12-14T09:00:00.000Z');

/** Holders, allowances and exemption years (S09, B15; ADR 0002, ADR 0027). */
describe('exemption years', () => {
  const t = new ExemptionTestApp();
  let hid: string;
  let me: string;
  let kim: string;
  let robin: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    t.clock.set(NOW);
    hid = t.hid();
    me = t.ownPersons.manager;
    await t.dataSource.query('DELETE FROM exemption_holder');
    await t.dataSource.query('DELETE FROM person WHERE user_id IS NULL');
    kim = await t.seedPerson(hid, { name: 'Kim' });
    robin = await t.seedPerson(hid, { name: 'Robin' });
  });

  const create = (values: object, user: ExemptionUser = 'manager', householdId = hid) =>
    t
      .send(user, 'post', `/households/${householdId}/exemption-years`)
      .send({ id: t.newId(), taxYear: 2026, personIds: [me], ...values });
  const list = (query = '', user: ExemptionUser = 'manager', householdId = hid) =>
    t.send(user, 'get', `/households/${householdId}/exemption-years${query}`);
  const holders = (user: ExemptionUser = 'manager', householdId = hid) =>
    t.send(user, 'get', `/households/${householdId}/exemption-holders`);
  const read = (id: string, user: ExemptionUser = 'manager') =>
    t.send(user, 'get', `/exemption-years/${id}`);
  const remove = (id: string, user: ExemptionUser = 'manager') =>
    t.send(user, 'delete', `/exemption-years/${id}`);
  const expectProblem = (response: Response, status: number, code: string) => {
    expect([response.status, response.body.code]).toEqual([status, code]);
  };
  const count = async (table: string, householdId = hid) =>
    (
      (await t.dataSource.query(`SELECT count(*)::int AS n FROM ${table} WHERE household_id = $1`, [
        householdId,
      ])) as { n: number }[]
    )[0]!.n;
  const addOrder = (yearId: string, amountCents = 30_000, householdId = hid) =>
    t.dataSource.query(
      `INSERT INTO exemption_order (id, household_id, exemption_year_id, bank_key, amount_cents,
                                    created_at)
       VALUES ($1, $2, $3, 'ing', $4, now())`,
      [randomUUID(), householdId, yearId, amountCents],
    );

  describe('GET /api/exemption-allowances', () => {
    it('lists the allowance rows for every signed-in user', async () => {
      const response = await t.send('stranger', 'get', '/exemption-allowances');
      expect(response.status).toBe(200);
      expect(response.body).toEqual([
        { taxYear: 2009, singleCents: 80_100, jointCents: 160_200 },
        { taxYear: 2023, singleCents: 100_000, jointCents: 200_000 },
      ]);
    });

    it('answers 401 without a session', async () => {
      expectProblem(
        await t.anonymous('get', '/exemption-allowances'),
        401,
        ErrorCode.UNAUTHENTICATED,
      );
    });
  });

  describe('POST /api/households/:hid/exemption-years', () => {
    it('starts a single year for the own person with the allowance of the tax year', async () => {
      const id = t.newId();
      const response = await create({ id });
      expect(response.status).toBe(201);
      expect(response.body).toEqual({
        id,
        householdId: hid,
        taxYear: 2026,
        holder: {
          id: expect.any(String),
          householdId: hid,
          assessment: 'single',
          persons: [{ id: me, name: 'Alex Muster' }],
        },
        allowanceCents: 100_000,
        distributedCents: 0,
        usedCents: 0,
        orderCount: 0,
        rolledOver: false,
        createdAt: NOW.toISOString(),
        orders: [],
      });
      expect(
        await t.dataSource.query(
          'SELECT person_id, tax_year FROM exemption_year_person WHERE exemption_year_id = $1',
          [id],
        ),
      ).toEqual([{ person_id: me, tax_year: 2026 }]);
    });

    it('starts a joint year and finds the couple again in any order', async () => {
      const first = await create({ taxYear: 2022, personIds: [kim, robin] });
      expect(first.status).toBe(201);
      expect(first.body).toMatchObject({
        allowanceCents: 160_200,
        holder: {
          assessment: 'joint',
          persons: [
            { id: kim, name: 'Kim' },
            { id: robin, name: 'Robin' },
          ],
        },
      });
      const second = await create({ taxYear: 2023, personIds: [robin, kim] });
      expect(second.status).toBe(201);
      expect(second.body.holder).toEqual(first.body.holder);
      expect(second.body.allowanceCents).toBe(200_000);
      expect(await count('exemption_holder')).toBe(1);
    });

    it('answers a repeated request with the stored year and refuses another use of the id', async () => {
      const id = t.newId();
      expect((await create({ id, personIds: [kim, robin] })).status).toBe(201);
      const again = await create({ id, personIds: [robin, kim.toUpperCase()] });
      expect(again.status).toBe(200);
      expect(again.body).toMatchObject({ id, taxYear: 2026 });
      expectProblem(await create({ id, personIds: [kim] }), 409, ErrorCode.ID_CONFLICT);
      expectProblem(
        await create({ id, taxYear: 2025, personIds: [kim, robin] }),
        409,
        ErrorCode.ID_CONFLICT,
      );
      // A year of another household with this id.
      const strangerYear = await create(
        { personIds: [t.ownPersons.stranger] },
        'stranger',
        t.hid('stranger'),
      );
      expectProblem(await create({ id: strangerYear.body.id }), 409, ErrorCode.ID_CONFLICT);
      expect(await count('exemption_year')).toBe(1);
    });

    it('gives a person one year per tax year, alone or as a couple', async () => {
      expect((await create({ personIds: [kim] })).status).toBe(201);
      expectProblem(
        await create({ personIds: [robin, kim] }),
        409,
        ErrorCode.EXEMPTION_YEAR_EXISTS,
      );
      expectProblem(await create({ personIds: [kim] }), 409, ErrorCode.EXEMPTION_YEAR_EXISTS);
      expect((await create({ taxYear: 2025, personIds: [robin, kim] })).status).toBe(201);
      expect(await count('exemption_year')).toBe(2);
    });

    it.each([
      ['before 2009', '2026-12-14T09:00:00Z', 2008, 2027],
      ['after the next year', '2026-12-14T09:00:00Z', 2028, 2027],
      ['the next year before October', '2026-09-30T21:59:59Z', 2027, 2026],
    ])('answers 422 for a tax year %s', async (_, now, taxYear, maxTaxYear) => {
      t.clock.set(new Date(now));
      const response = await create({ taxYear });
      expectProblem(response, 422, ErrorCode.EXEMPTION_TAX_YEAR_OUT_OF_RANGE);
      expect(response.body.params).toEqual({ minTaxYear: 2009, maxTaxYear });
      expect(await count('exemption_year')).toBe(0);
    });

    it('allows the next year from 1 October in Berlin', async () => {
      t.clock.set(new Date('2026-09-30T22:00:00Z'));
      expect((await create({ taxYear: 2027 })).status).toBe(201);
    });

    it.each<[string, object, Record<string, string>]>([
      ['no persons', { personIds: [] }, { personIds: 'ARRAY_MIN_SIZE' }],
      [
        'three persons',
        { personIds: [randomUUID(), randomUUID(), randomUUID()] },
        { personIds: 'ARRAY_MAX_SIZE' },
      ],
      ['a person twice', { personIds: ['A', 'A'] }, { personIds: 'ARRAY_UNIQUE' }],
      ['an id that is no UUID', { personIds: ['kim'] }, { personIds: 'IS_UUID' }],
      ['a tax year as text', { taxYear: '2026' }, { taxYear: 'IS_INT' }],
      ['an id of version 4', { id: randomUUID() }, { id: 'IS_UUID' }],
      [
        'an old id',
        { id: uuidv7(new Date('2026-12-13T08:59:59Z')) },
        { id: 'CLIENT_ID_OUT_OF_WINDOW' },
      ],
      ['a holder of the server', { holderId: randomUUID() }, { holderId: 'UNKNOWN_FIELD' }],
    ])('refuses %s', async (_, values, errors) => {
      const response = await create(values);
      expect(response.status).toBe(400);
      expect(
        Object.fromEntries(
          Object.entries(response.body.errors as Record<string, { code: string }>).map(
            ([field, error]) => [field, error.code],
          ),
        ),
      ).toEqual(errors);
    });

    it('refuses persons that are not in the household', async () => {
      for (const personIds of [[randomUUID()], [kim, t.ownPersons.stranger]]) {
        const response = await create({ personIds });
        expect(response.status).toBe(400);
        expect(response.body.errors).toEqual({ personIds: { code: 'PERSON_UNKNOWN', params: {} } });
      }
      expect(await count('exemption_holder')).toBe(0);
    });

    it('answers 401 without a session', async () => {
      expectProblem(
        await t.anonymous('post', `/households/${hid}/exemption-years`).send({}),
        401,
        ErrorCode.UNAUTHENTICATED,
      );
    });

    it("answers 404 in another user's private household and in a shared one", async () => {
      expectProblem(
        await create({ personIds: [t.ownPersons.stranger] }, 'manager', t.hid('stranger')),
        404,
        ErrorCode.NOT_FOUND,
      );
      for (const user of ['manager', 'member'] as const) {
        expectProblem(await create({}, user, t.sharedHouseholdId), 404, ErrorCode.NOT_FOUND);
      }
      expect(await count('exemption_year', t.hid('stranger'))).toBe(0);
      expect(await count('exemption_year', t.sharedHouseholdId)).toBe(0);
    });
  });

  describe('GET /api/households/:hid/exemption-years and …/exemption-holders', () => {
    it('lists the years by tax year with the sums of their orders, or those of one tax year', async () => {
      const own = (await create({ taxYear: 2026 })).body.id as string;
      const couple = (await create({ taxYear: 2025, personIds: [kim, robin] })).body.id as string;
      await addOrder(own, 30_000);
      await addOrder(couple, 50_000);
      const all = await list();
      expect(all.status).toBe(200);
      expect(
        (all.body as { id: string; distributedCents: number; orderCount: number }[]).map(
          ({ id, distributedCents, orderCount }) => [id, distributedCents, orderCount],
        ),
      ).toEqual([
        [couple, 50_000, 1],
        [own, 30_000, 1],
      ]);
      expect((await list('?taxYear=2026')).body.map(({ id }: { id: string }) => id)).toEqual([own]);
      expect((await list('?taxYear=2024')).body).toEqual([]);
    });

    it('lists the holders with their persons', async () => {
      await create({ personIds: [kim, robin] });
      // Holders of the same millisecond have no order but their random ids.
      t.clock.set(new Date(NOW.getTime() + 1000));
      await create({ taxYear: 2025 });
      const response = await holders();
      expect(response.status).toBe(200);
      expect(response.body).toEqual([
        {
          id: expect.any(String),
          householdId: hid,
          assessment: 'joint',
          persons: [
            { id: kim, name: 'Kim' },
            { id: robin, name: 'Robin' },
          ],
        },
        {
          id: expect.any(String),
          householdId: hid,
          assessment: 'single',
          persons: [{ id: me, name: 'Alex Muster' }],
        },
      ]);
    });

    it.each(['abc', '2008', '2200', '2026.5'])('refuses ?taxYear=%s', async (taxYear) => {
      const response = await list(`?taxYear=${taxYear}`);
      expect(response.status).toBe(400);
      expect(Object.keys(response.body.errors)).toEqual(['taxYear']);
    });

    it('answers 401 without a session', async () => {
      for (const path of ['exemption-years', 'exemption-holders']) {
        expectProblem(
          await t.anonymous('get', `/households/${hid}/${path}`),
          401,
          ErrorCode.UNAUTHENTICATED,
        );
      }
    });

    it("answers 404 for another user's private household", async () => {
      for (const [user, householdId] of [
        ['manager', t.hid('stranger')],
        ['member', t.hid()],
      ] as const) {
        expectProblem(await list('', user, householdId), 404, ErrorCode.NOT_FOUND);
        expectProblem(await holders(user, householdId), 404, ErrorCode.NOT_FOUND);
      }
    });

    it('answers an empty list in a shared household without shares, not the own years', async () => {
      expect((await create({})).status).toBe(201);
      for (const user of ['manager', 'member'] as const) {
        for (const response of [
          await list('', user, t.sharedHouseholdId),
          await holders(user, t.sharedHouseholdId),
        ]) {
          expect([response.status, response.body]).toEqual([200, []]);
        }
      }
    });
  });

  describe('GET and DELETE /api/exemption-years/:id', () => {
    it('reads a year with its orders', async () => {
      const id = (await create({})).body.id as string;
      await addOrder(id, 12_345);
      const response = await read(id);
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        id,
        distributedCents: 12_345,
        orderCount: 1,
        orders: [
          {
            id: expect.any(String),
            householdId: hid,
            exemptionYearId: id,
            bankKey: 'ing',
            bankName: null,
            amountCents: 12_345,
            usedCents: 0,
            createdAt: expect.any(String),
          },
        ],
      });
      expect(response.body.usedCents).toBe(0);
    });

    it('deletes a year without orders; its holder stays', async () => {
      const id = (await create({ personIds: [kim, robin] })).body.id as string;
      expect((await remove(id)).status).toBe(204);
      expect(await count('exemption_year')).toBe(0);
      expect(await count('exemption_year_person')).toBe(0);
      expect(await count('exemption_holder')).toBe(1);
      expectProblem(await read(id), 404, ErrorCode.NOT_FOUND);
      expectProblem(await remove(id), 404, ErrorCode.NOT_FOUND);
    });

    it('keeps a year with orders', async () => {
      const id = (await create({})).body.id as string;
      await addOrder(id);
      expectProblem(await remove(id), 409, ErrorCode.EXEMPTION_YEAR_HAS_ORDERS);
      expect(await count('exemption_year')).toBe(1);
    });

    it('answers 401 without a session', async () => {
      const id = (await create({})).body.id as string;
      expectProblem(
        await t.anonymous('get', `/exemption-years/${id}`),
        401,
        ErrorCode.UNAUTHENTICATED,
      );
      expectProblem(
        await t.anonymous('delete', `/exemption-years/${id}`),
        401,
        ErrorCode.UNAUTHENTICATED,
      );
    });

    it('answers 404 for a year of another household and deletes nothing', async () => {
      const foreign = (
        await create({ personIds: [t.ownPersons.stranger] }, 'stranger', t.hid('stranger'))
      ).body.id as string;
      const own = (await create({})).body.id as string;
      for (const [user, id] of [
        ['manager', foreign],
        ['member', own],
        ['manager', randomUUID()],
        ['manager', 'not-a-uuid'],
      ] as const) {
        expectProblem(await read(id, user), 404, ErrorCode.NOT_FOUND);
        expectProblem(await remove(id, user), 404, ErrorCode.NOT_FOUND);
      }
      expect(await count('exemption_year', t.hid('stranger'))).toBe(1);
      expect(await count('exemption_year')).toBe(1);
    });
  });

  it('goes with the account of the managing user, all of it', async () => {
    const user = await seedUser(t.app, { email: 'leaving@example.org', name: 'Jo Geht' });
    const own = await t.seedPerson(user.householdId, { userId: user.id });
    const child = await t.seedPerson(user.householdId, { name: 'Kind' });
    for (const [personIds, taxYear] of [
      [[own], 2026],
      [[own, child], 2025],
    ] as const) {
      const holder = randomUUID();
      await t.dataSource.query(
        `INSERT INTO exemption_holder (id, household_id, person_id, partner_person_id, created_by, created_at)
         VALUES ($1, $2, $3, $4, $5, now())`,
        [holder, user.householdId, personIds[0], personIds[1] ?? null, user.id],
      );
      const year = randomUUID();
      await t.dataSource.transaction(async (manager) => {
        await manager.query(
          `INSERT INTO exemption_year (id, household_id, holder_id, tax_year, created_at)
           VALUES ($1, $2, $3, $4, now())`,
          [year, user.householdId, holder, taxYear],
        );
        for (const personId of personIds) {
          await manager.query(
            `INSERT INTO exemption_year_person (household_id, exemption_year_id, person_id, tax_year)
             VALUES ($1, $2, $3, $4)`,
            [user.householdId, year, personId, taxYear],
          );
        }
      });
      await addOrder(year, 40_000, user.householdId);
    }

    expect(
      await t.app.get(AccountRemoval).remove(user.id, '192.0.2.1', async () => null),
    ).toBeNull();

    for (const table of [
      'person',
      'exemption_holder',
      'exemption_year',
      'exemption_year_person',
      'exemption_order',
    ]) {
      expect([table, await count(table, user.householdId)]).toEqual([table, 0]);
    }
    // Nothing of the other households went with it.
    expect(await count('person')).toBe(3);
  });
});
