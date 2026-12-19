import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ExemptionTestApp, type ExemptionUser } from './exemption-support.js';

/** The assessment of an exemption year (B15; ADR 0027, point 5). */
describe('PATCH /api/exemption-years/:id', () => {
  const t = new ExemptionTestApp();
  let hid: string;
  let me: string;
  let sam: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = t.hid();
    me = t.ownPersons.manager;
    await t.dataSource.query('DELETE FROM exemption_holder');
    await t.dataSource.query('DELETE FROM person WHERE user_id IS NULL');
    sam = await t.seedPerson(hid, { name: 'Sam' });
  });

  const createYear = async (personIds: string[], taxYear = 2026) => {
    const response = await t
      .send('manager', 'post', `/households/${hid}/exemption-years`)
      .send({ id: t.newId(), taxYear, personIds });
    expect(response.status).toBe(201);
    return response.body.id as string;
  };
  const addOrder = (yearId: string, amountCents: number) =>
    t.dataSource.query(
      `INSERT INTO exemption_order (id, household_id, exemption_year_id, bank_name, amount_cents,
                                    created_at)
       VALUES ($1, $2, $3, $4, $5, now())`,
      [randomUUID(), hid, yearId, `Bank ${randomUUID()}`, amountCents],
    );
  const assess = (id: string, personIds: unknown, user: ExemptionUser = 'manager') =>
    t.send(user, 'patch', `/exemption-years/${id}`).send({ personIds });
  const personsOf = async (yearId: string) =>
    (
      (await t.dataSource.query(
        'SELECT person_id FROM exemption_year_person WHERE exemption_year_id = $1 ORDER BY person_id',
        [yearId],
      )) as { person_id: string }[]
    ).map((row) => row.person_id);
  const expectProblem = (response: Response, status: number, code: string) => {
    expect([response.status, response.body.code]).toEqual([status, code]);
  };

  it('switches a single year to joint assessment with its orders', async () => {
    const id = await createYear([me]);
    await addOrder(id, 90_000);
    const response = await assess(id, [me, sam]);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      id,
      taxYear: 2026,
      holder: {
        assessment: 'joint',
        persons: [
          { id: me, name: 'Alex Muster' },
          { id: sam, name: 'Sam' },
        ],
      },
      allowanceCents: 200_000,
      distributedCents: 90_000,
      orderCount: 1,
    });
    expect(await personsOf(id)).toEqual([me, sam].sort());
  });

  it('uses the couple’s holder if it exists already', async () => {
    await createYear([sam, me], 2025);
    const id = await createYear([me]);
    const response = await assess(id, [me, sam]);
    expect(response.status).toBe(200);
    expect(response.body.holder.persons.map(({ id: person }: { id: string }) => person)).toEqual([
      sam,
      me,
    ]);
    expect(
      await t.dataSource.query(
        'SELECT count(*)::int AS n FROM exemption_holder WHERE household_id = $1',
        [hid],
      ),
    ).toEqual([{ n: 2 }]);
  });

  it('switches back to single assessment when the orders fit the single allowance', async () => {
    const id = await createYear([me, sam]);
    await addOrder(id, 100_000);
    const response = await assess(id, [sam]);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      holder: { assessment: 'single', persons: [{ id: sam }] },
      allowanceCents: 100_000,
      distributedCents: 100_000,
    });
    expect(await personsOf(id)).toEqual([sam]);
  });

  it('refuses single assessment while the orders exceed its allowance', async () => {
    const id = await createYear([me, sam]);
    await addOrder(id, 100_000);
    await addOrder(id, 50_000);
    const response = await assess(id, [me]);
    expectProblem(response, 422, ErrorCode.EXEMPTION_ALLOWANCE_EXCEEDED);
    expect(response.body.params).toEqual({ allowanceCents: 100_000, distributedCents: 150_000 });
    expect(await personsOf(id)).toEqual([me, sam].sort());
  });

  it('refuses joint assessment while the partner has an own year of the tax year (no merge)', async () => {
    const id = await createYear([me]);
    const partnerYear = await createYear([sam]);
    expectProblem(await assess(id, [me, sam]), 409, ErrorCode.EXEMPTION_PARTNER_HAS_YEAR);
    expect(await personsOf(id)).toEqual([me]);
    expect(await personsOf(partnerYear)).toEqual([sam]);
    // After the partner's year is deleted, the switch works.
    expect((await t.send('manager', 'delete', `/exemption-years/${partnerYear}`)).status).toBe(204);
    expect((await assess(id, [me, sam])).status).toBe(200);
  });

  it('allows joint assessment when the partner has years of other tax years only', async () => {
    await createYear([sam], 2025);
    const id = await createYear([me]);
    expect((await assess(id, [me, sam])).status).toBe(200);
  });

  it('changes nothing for the same persons', async () => {
    const id = await createYear([me, sam]);
    const response = await assess(id, [sam.toUpperCase(), me]);
    expect(response.status).toBe(200);
    expect(response.body.holder.assessment).toBe('joint');
  });

  it.each<[string, unknown, string]>([
    ['no persons', [], 'ARRAY_MIN_SIZE'],
    ['three persons', [randomUUID(), randomUUID(), randomUUID()], 'ARRAY_MAX_SIZE'],
    ['an id that is no UUID', ['sam'], 'IS_UUID'],
  ])('refuses %s', async (_, personIds, code) => {
    const id = await createYear([me]);
    const response = await assess(id, personIds);
    expect(response.status).toBe(400);
    expect(response.body.errors).toMatchObject({ personIds: { code } });
  });

  it('refuses persons that are not in the household and fields of the server', async () => {
    const id = await createYear([me]);
    const unknown = await assess(id, [me, t.ownPersons.stranger]);
    expect(unknown.body.errors).toEqual({ personIds: { code: 'PERSON_UNKNOWN', params: {} } });
    const extra = await t
      .send('manager', 'patch', `/exemption-years/${id}`)
      .send({ personIds: [me], taxYear: 2025 });
    expect(extra.body.errors).toMatchObject({ taxYear: { code: 'UNKNOWN_FIELD' } });
    expect(await personsOf(id)).toEqual([me]);
  });

  it('answers 401 without a session', async () => {
    const id = await createYear([me]);
    expectProblem(
      await t.anonymous('patch', `/exemption-years/${id}`).send({ personIds: [me, sam] }),
      401,
      ErrorCode.UNAUTHENTICATED,
    );
  });

  it('answers 404 for a year of another household and changes nothing', async () => {
    const stranger = t.ownPersons.stranger;
    const foreign = await t
      .send('stranger', 'post', `/households/${t.hid('stranger')}/exemption-years`)
      .send({ id: t.newId(), taxYear: 2026, personIds: [stranger] });
    const own = await createYear([me]);
    expectProblem(await assess(foreign.body.id, [me]), 404, ErrorCode.NOT_FOUND);
    expectProblem(await assess(own, [me, sam], 'member'), 404, ErrorCode.NOT_FOUND);
    expect(await personsOf(foreign.body.id)).toEqual([stranger]);
    expect(await personsOf(own)).toEqual([me]);
  });
});
