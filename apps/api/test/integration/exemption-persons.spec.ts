import { randomUUID } from 'node:crypto';
import { ErrorCode, PERSONS_PER_HOUSEHOLD } from '@fintrack/shared';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import { ExemptionTestApp, type ExemptionUser } from './exemption-support.js';
import { householdLock, whileLocked } from './locks.js';

/** The persons of the tax exemption (S09, B15, B32; ADR 0002, ADR 0027). */
describe('persons', () => {
  const t = new ExemptionTestApp();
  let hid: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = t.hid();
    // Every test starts with the own persons only.
    await t.dataSource.query('DELETE FROM exemption_holder');
    await t.dataSource.query('DELETE FROM person WHERE user_id IS NULL');
  });

  const list = (user: ExemptionUser = 'manager', householdId = hid) =>
    t.send(user, 'get', `/households/${householdId}/persons`);
  const create = (values: object, user: ExemptionUser = 'manager', householdId = hid) =>
    t.send(user, 'post', `/households/${householdId}/persons`).send(values);
  const rename = (id: string, values: object, user: ExemptionUser = 'manager') =>
    t.send(user, 'patch', `/persons/${id}`).send(values);
  const remove = (id: string, user: ExemptionUser = 'manager') =>
    t.send(user, 'delete', `/persons/${id}`);
  const stored = async () =>
    (
      (await t.dataSource.query(
        `SELECT id, user_id, display_name FROM person WHERE household_id = $1 ORDER BY created_at, id`,
        [hid],
      )) as { id: string; user_id: string | null; display_name: string | null }[]
    ).map((row) => [row.user_id === null ? 'person' : 'own', row.display_name]);
  const expectProblem = (response: Response, status: number, code: string) => {
    expect([response.status, response.body.code]).toEqual([status, code]);
  };
  const addHolder = async (personId: string, partnerId: string | null = null) => {
    const id = randomUUID();
    await t.dataSource.query(
      `INSERT INTO exemption_holder (id, household_id, person_id, partner_person_id, created_at)
       VALUES ($1, $2, $3, $4, now())`,
      [id, hid, personId, partnerId],
    );
    return id;
  };
  const holders = async () =>
    (
      (await t.dataSource.query(
        'SELECT id FROM exemption_holder WHERE household_id = $1 ORDER BY id',
        [hid],
      )) as { id: string }[]
    ).map((row) => row.id);

  describe('GET /api/households/:hid/persons', () => {
    it('lists the own person with the account name first, then the others', async () => {
      t.clock.advance(1000);
      const kim = await t.seedPerson(hid, { name: 'Kim' });
      const response = await list();
      expect(response.status).toBe(200);
      expect(response.body).toEqual([
        {
          id: t.ownPersons.manager,
          householdId: hid,
          name: 'Alex Muster',
          hasAccount: true,
          createdAt: expect.any(String),
        },
        {
          id: kim,
          householdId: hid,
          name: 'Kim',
          hasAccount: false,
          createdAt: t.clock.now().toISOString(),
        },
      ]);
    });

    it('shows the account name as it is now', async () => {
      await t.dataSource.query('UPDATE app_user SET name = $2 WHERE id = $1', [
        t.users.manager.id,
        'Alex Neu',
      ]);
      expect((await list()).body[0]).toMatchObject({ name: 'Alex Neu' });
      await t.dataSource.query('UPDATE app_user SET name = $2 WHERE id = $1', [
        t.users.manager.id,
        'Alex Muster',
      ]);
    });

    it('answers 401 without a session', async () => {
      expectProblem(
        await t.anonymous('get', `/households/${hid}/persons`),
        401,
        ErrorCode.UNAUTHENTICATED,
      );
    });

    it("answers 404 for another user's private household and for a shared one", async () => {
      expectProblem(await list('manager', t.hid('stranger')), 404, ErrorCode.NOT_FOUND);
      expectProblem(await list('manager', t.sharedHouseholdId), 404, ErrorCode.NOT_FOUND);
      expectProblem(await list('member', t.sharedHouseholdId), 404, ErrorCode.NOT_FOUND);
    });
  });

  describe('POST /api/households/:hid/persons', () => {
    it('adds a person without an account, trimmed', async () => {
      const id = t.newId();
      const response = await create({ id, name: '  Kim ' });
      expect(response.status).toBe(201);
      expect(response.body).toEqual({
        id,
        householdId: hid,
        name: 'Kim',
        hasAccount: false,
        createdAt: t.clock.now().toISOString(),
      });
      expect(await stored()).toEqual([
        ['own', null],
        ['person', 'Kim'],
      ]);
    });

    it('answers a repeated request with the stored person and refuses another use of the id', async () => {
      const id = t.newId();
      expect((await create({ id, name: 'Kim' })).status).toBe(201);
      const again = await create({ id, name: 'Kim' });
      expect(again.status).toBe(200);
      expect(again.body).toMatchObject({ id, name: 'Kim' });
      expectProblem(await create({ id, name: 'Robin' }), 409, ErrorCode.ID_CONFLICT);
      // The id of the own person, and an id of another household.
      expectProblem(
        await create({ id: t.ownPersons.manager, name: 'Kim' }),
        409,
        ErrorCode.ID_CONFLICT,
      );
      const foreign = await t.seedPerson(t.hid('stranger'), { name: 'Kim' });
      expectProblem(await create({ id: foreign, name: 'Kim' }), 409, ErrorCode.ID_CONFLICT);
      expect(await stored()).toEqual([
        ['own', null],
        ['person', 'Kim'],
      ]);
    });

    it.each<[string, object, Record<string, string>]>([
      ['no fields', { id: undefined, name: undefined }, { id: 'IS_UUID', name: 'IS_NOT_EMPTY' }],
      ['a blank name', { name: '   ' }, { name: 'IS_NOT_EMPTY' }],
      ['a name of 61 characters', { name: 'x'.repeat(61) }, { name: 'MAX_LENGTH' }],
      ['a name with a line break', { name: 'Kim\nRobin' }, { name: 'MATCHES' }],
      ['an id of version 4', { id: randomUUID() }, { id: 'IS_UUID' }],
      [
        'an old id',
        { id: uuidv7(new Date('2026-12-13T08:59:59Z')) },
        { id: 'CLIENT_ID_OUT_OF_WINDOW' },
      ],
      ['a link to a user', { userId: randomUUID() }, { userId: 'UNKNOWN_FIELD' }],
    ])('refuses %s', async (_, values, errors) => {
      const response = await create({ id: t.newId(), name: 'Kim', ...values });
      expect(response.status).toBe(400);
      expect(response.body.code).toBe(ErrorCode.VALIDATION_FAILED);
      expect(
        Object.fromEntries(
          Object.entries(response.body.errors as Record<string, { code: string }>).map(
            ([field, error]) => [field, error.code],
          ),
        ),
      ).toEqual(errors);
      expect(await stored()).toEqual([['own', null]]);
    });

    it(`keeps at most ${PERSONS_PER_HOUSEHOLD} persons, the own one included`, async () => {
      for (let i = 1; i < PERSONS_PER_HOUSEHOLD; i++) await t.seedPerson(hid, { name: `P${i}` });
      const response = await create({ id: t.newId(), name: 'Eine zu viel' });
      expectProblem(response, 409, ErrorCode.PERSONS_LIMIT_REACHED);
      expect(response.body.params).toEqual({ limit: PERSONS_PER_HOUSEHOLD });
      expect(await stored()).toHaveLength(PERSONS_PER_HOUSEHOLD);
    });

    it('counts under the household lock: one of two requests gets the last place', async () => {
      for (let i = 2; i < PERSONS_PER_HOUSEHOLD; i++) await t.seedPerson(hid, { name: `P${i}` });
      const responses = await whileLocked(t.dataSource, householdLock(hid), [
        () => create({ id: t.newId(), name: 'Kim' }),
        () => create({ id: t.newId(), name: 'Robin' }),
      ]);
      expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
      expect(await stored()).toHaveLength(PERSONS_PER_HOUSEHOLD);
    });

    it('answers 401 without a session', async () => {
      expectProblem(
        await t.anonymous('post', `/households/${hid}/persons`).send({ id: t.newId(), name: 'K' }),
        401,
        ErrorCode.UNAUTHENTICATED,
      );
    });

    it("answers 404 in another user's private household and in a shared one, and adds nobody", async () => {
      expectProblem(
        await create({ id: t.newId(), name: 'Kim' }, 'manager', t.hid('stranger')),
        404,
        ErrorCode.NOT_FOUND,
      );
      for (const user of ['manager', 'member'] as const) {
        expectProblem(
          await create({ id: t.newId(), name: 'Kim' }, user, t.sharedHouseholdId),
          404,
          ErrorCode.NOT_FOUND,
        );
      }
      expect(await t.rows('person', t.sharedHouseholdId)).toEqual([]);
      expect(await t.rows('person', t.hid('stranger'))).toHaveLength(1);
    });
  });

  describe('PATCH /api/persons/:id', () => {
    it('renames a person', async () => {
      const kim = await t.seedPerson(hid, { name: 'Kim' });
      const response = await rename(kim, { name: ' Kim Muster ' });
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ id: kim, name: 'Kim Muster', hasAccount: false });
      expect(await stored()).toEqual([
        ['own', null],
        ['person', 'Kim Muster'],
      ]);
    });

    it('refuses the own person: its name is the account name', async () => {
      expectProblem(
        await rename(t.ownPersons.manager, { name: 'Alex' }),
        409,
        ErrorCode.PERSON_IS_ACCOUNT_OWNER,
      );
      expect(await stored()).toEqual([['own', null]]);
    });

    it.each<[string, object, string]>([
      ['no name', {}, 'IS_NOT_EMPTY'],
      ['a blank name', { name: ' ' }, 'IS_NOT_EMPTY'],
      ['a name of 61 characters', { name: 'x'.repeat(61) }, 'MAX_LENGTH'],
    ])('refuses %s', async (_, values, code) => {
      const kim = await t.seedPerson(hid, { name: 'Kim' });
      const response = await rename(kim, values);
      expect(response.status).toBe(400);
      expect(response.body.errors).toMatchObject({ name: { code } });
    });

    it('answers 401 without a session', async () => {
      const kim = await t.seedPerson(hid, { name: 'Kim' });
      expectProblem(
        await t.anonymous('patch', `/persons/${kim}`).send({ name: 'Robin' }),
        401,
        ErrorCode.UNAUTHENTICATED,
      );
    });

    it('answers 404 for a person of another household and changes nothing', async () => {
      const foreign = await t.seedPerson(t.hid('stranger'), { name: 'Kim' });
      for (const id of [foreign, t.ownPersons.stranger, randomUUID(), 'not-a-uuid']) {
        expectProblem(await rename(id, { name: 'Robin' }), 404, ErrorCode.NOT_FOUND);
      }
      // The member of the shared household cannot reach the manager's persons either.
      const kim = await t.seedPerson(hid, { name: 'Kim' });
      expectProblem(await rename(kim, { name: 'Robin' }, 'member'), 404, ErrorCode.NOT_FOUND);
      expect(
        await t.dataSource.query('SELECT display_name FROM person WHERE id = ANY($1)', [
          [foreign, kim],
        ]),
      ).toEqual([{ display_name: 'Kim' }, { display_name: 'Kim' }]);
    });
  });

  describe('DELETE /api/persons/:id', () => {
    it('deletes a person without holders', async () => {
      const kim = await t.seedPerson(hid, { name: 'Kim' });
      expect((await remove(kim)).status).toBe(204);
      expect(await stored()).toEqual([['own', null]]);
      expectProblem(await remove(kim), 404, ErrorCode.NOT_FOUND);
    });

    it('deletes a person with the holders that have no years, the partner stays', async () => {
      const kim = await t.seedPerson(hid, { name: 'Kim' });
      t.clock.advance(1000);
      const robin = await t.seedPerson(hid, { name: 'Robin' });
      await addHolder(kim);
      await addHolder(kim, robin);
      const robinAlone = await addHolder(robin);
      expect((await remove(kim)).status).toBe(204);
      expect(await stored()).toEqual([
        ['own', null],
        ['person', 'Robin'],
      ]);
      expect(await holders()).toEqual([robinAlone]);
    });

    it.each<[string, (kim: string, robin: string) => string[]]>([
      ['alone', (kim) => [kim]],
      ['as a couple', (kim, robin) => [robin, kim]],
    ])('refuses a person while a holder of theirs has a year (%s)', async (_, personIds) => {
      const kim = await t.seedPerson(hid, { name: 'Kim' });
      t.clock.advance(1000);
      const robin = await t.seedPerson(hid, { name: 'Robin' });
      const year = await t
        .send('manager', 'post', `/households/${hid}/exemption-years`)
        .send({ id: t.newId(), taxYear: 2026, personIds: personIds(kim, robin) });
      expect(year.status).toBe(201);
      // The other holder of the person has no years; it stays as well.
      await addHolder(kim, personIds(kim, robin).length === 1 ? robin : null);
      const before = await holders();
      expectProblem(await remove(kim), 409, ErrorCode.PERSON_HAS_HOLDERS);
      expect(await stored()).toEqual([
        ['own', null],
        ['person', 'Kim'],
        ['person', 'Robin'],
      ]);
      expect(await holders()).toEqual(before);
      expect(await t.rows('exemption_year', hid)).toHaveLength(1);
    });

    it('refuses the own person', async () => {
      expectProblem(await remove(t.ownPersons.manager), 409, ErrorCode.PERSON_IS_ACCOUNT_OWNER);
      expect(await stored()).toEqual([['own', null]]);
    });

    it('answers 401 without a session', async () => {
      const kim = await t.seedPerson(hid, { name: 'Kim' });
      expectProblem(await t.anonymous('delete', `/persons/${kim}`), 401, ErrorCode.UNAUTHENTICATED);
    });

    it('answers 404 for a person of another household and deletes nothing', async () => {
      const foreign = await t.seedPerson(t.hid('stranger'), { name: 'Kim' });
      expectProblem(await remove(foreign), 404, ErrorCode.NOT_FOUND);
      const kim = await t.seedPerson(hid, { name: 'Kim' });
      expectProblem(await remove(kim, 'member'), 404, ErrorCode.NOT_FOUND);
      expect(
        await t.dataSource.query('SELECT 1 FROM person WHERE id = ANY($1)', [[foreign, kim]]),
      ).toHaveLength(2);
    });
  });
});
