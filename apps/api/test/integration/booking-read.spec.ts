import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import type { Person } from './account-support.js';
import { BookingsTestApp } from './booking-support.js';
import { fieldCodes } from './goal-support.js';
import { seedAccount, seedBooking, seedGoal, seedUser } from './support.js';
import { inTimeZone } from './time-zone.js';

describe('reading bookings (S04, S05, S08)', () => {
  // A booking date is the same day in every time zone of the process.
  inTimeZone('Pacific/Apia');
  const t = new BookingsTestApp();
  let hid: string;
  let account: string;
  let goal: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    account = await seedAccount(t.app, hid);
    goal = await seedGoal(t.app, hid, account);
  });

  /** A booking created `minutes` after the clock of the tests. */
  const seed = (values: Parameters<typeof seedBooking>[3] = {}, goalId = goal, minutes = 0) => {
    const createdAt = new Date(t.clock.now().getTime() + minutes * 60_000);
    return seedBooking(t.app, hid, goalId, { id: uuidv7(createdAt), createdAt, ...values });
  };
  const list = (person: Person, query = '', householdId = hid) =>
    t.send(person, 'get', `/households/${householdId}/bookings${query}`);
  const ids = async (query: string, person: Person = 'viewer') => {
    const response = await list(person, query);
    expect(response.status).toBe(200);
    return (response.body as { items: { id: string }[] }).items.map((item) => item.id);
  };
  const read = (person: Person, id: string) => t.send(person, 'get', `/bookings/${id}`);

  /** Who may read bookings: those who may read the goals (ADR 0011). */
  const READERS: [Person, boolean, number][] = [
    ['admin', true, 200],
    ['admin', false, 200],
    ['editor', true, 200],
    ['editor', false, 404],
    ['viewer', true, 200],
    ['viewer', false, 404],
    ['stranger', true, 404],
  ];

  describe('GET /api/bookings/:id', () => {
    it('answers the booking with the name of who made it', async () => {
      const id = await seed({
        type: 'out',
        amountCents: 2_500,
        bookingDate: '2011-12-30',
        note: 'Erste Zeile\nzweite Zeile',
        createdBy: t.users.editor.id,
      });
      const response = await read('viewer', id);
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        id,
        householdId: hid,
        goalId: goal,
        cycleNo: 1,
        type: 'out',
        amountCents: 2_500,
        bookingDate: '2011-12-30',
        note: 'Erste Zeile\nzweite Zeile',
        createdByName: 'Max Mustermann',
        createdAt: t.clock.now().toISOString(),
        editedAt: null,
        source: 'manual',
        rateId: null,
      });
    });

    it('says "Deleted user" with null once the user account is gone', async () => {
      const gone = await seedUser(t.app, { email: `gone-${randomUUID()}@example.org` });
      const id = await seed({ createdBy: gone.id });
      await t.dataSource.query('DELETE FROM app_user WHERE id = $1', [gone.id]);
      expect((await read('admin', id)).body).toMatchObject({ createdByName: null });
    });

    it.each(READERS)('answers %s with shared goals %s: %i', async (person, goals, status) => {
      const household = await t.household({ goals });
      const goalId = await seedGoal(t.app, household, await seedAccount(t.app, household));
      const id = await seedBooking(t.app, household, goalId);
      expect((await read(person, id)).status).toBe(status);
    });

    it('answers the same 404 for a deleted, foreign, missing and malformed id', async () => {
      const deleted = await seed({ deletedAt: t.clock.now() });
      for (const [person, id] of [
        ['admin', deleted],
        ['stranger', await seed()],
        ['admin', randomUUID()],
        ['admin', 'not-a-uuid'],
        ['admin', goal],
      ] as const) {
        const response = await read(person, id);
        expect(response.status).toBe(404);
        expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND, params: {} });
      }
    });

    it('needs a session', async () => {
      expect((await request(t.server).get(`/api/bookings/${await seed()}`)).status).toBe(401);
    });
  });

  describe('GET /api/households/:hid/bookings', () => {
    it('lists the newest booking date first, then the newest booking, then by id', async () => {
      const older = await seed({ bookingDate: '2026-12-01' }, goal, 5);
      const first = await seed({ bookingDate: '2026-12-10' }, goal, 1);
      const second = await seed({ bookingDate: '2026-12-10' }, goal, 2);
      const createdAt = t.clock.now();
      const [low, high] = [
        '00000000-0000-7000-8000-000000000001',
        'ffffffff-ffff-7fff-bfff-ffffffffffff',
      ];
      await seedBooking(t.app, hid, goal, { id: low, bookingDate: '2026-12-01', createdAt });
      await seedBooking(t.app, hid, goal, { id: high, bookingDate: '2026-12-01', createdAt });
      expect(await ids('')).toEqual([second, first, older, high, low]);
    });

    it('pages by 10 at first and up to 100', async () => {
      const all: string[] = [];
      for (let i = 0; i < 23; i++) all.unshift(await seed({}, goal, i));
      const first = await list('viewer');
      expect(first.body).toMatchObject({ total: 23, page: 1, pageSize: 10 });
      expect(await ids('?page=3')).toEqual(all.slice(20));
      expect(await ids('?page=2&pageSize=7')).toEqual(all.slice(7, 14));
      expect(await ids('?pageSize=100')).toEqual(all);
      expect((await list('viewer', '?page=4')).body).toMatchObject({ items: [], total: 23 });
    });

    it('leaves out deleted bookings and those of other households', async () => {
      const kept = await seed();
      await seed({ deletedAt: t.clock.now() });
      const other = await t.household();
      await seedBooking(
        t.app,
        other,
        await seedGoal(t.app, other, await seedAccount(t.app, other)),
      );
      const response = await list('viewer');
      expect(response.body).toMatchObject({ total: 1 });
      expect(await ids('')).toEqual([kept]);
    });

    it('filters by year, month, account, goal, type and cycle, every filter with AND', async () => {
      const otherAccount = await seedAccount(t.app, hid);
      const otherGoal = await seedGoal(t.app, hid, otherAccount);
      const repeating = await seedGoal(t.app, hid, account, { cycleNo: 2 });
      const a = await seed({ bookingDate: '2025-01-15' }, goal, 1);
      const b = await seed({ bookingDate: '2025-03-15', type: 'out' }, goal, 2);
      const c = await seed({ bookingDate: '2026-01-31' }, otherGoal, 3);
      const d = await seed({ bookingDate: '2026-12-01', cycleNo: 1 }, repeating, 4);
      const e = await seed({ bookingDate: '2026-12-02', cycleNo: 2, type: 'out' }, repeating, 5);

      expect(await ids('?year=2025')).toEqual([b, a]);
      expect(await ids('?year=2025&year=2026')).toEqual([e, d, c, b, a]);
      expect(await ids('?month=1')).toEqual([c, a]);
      expect(await ids('?month=1&month=12&year=2026')).toEqual([e, d, c]);
      expect(await ids(`?accountId=${otherAccount}`)).toEqual([c]);
      expect(await ids(`?accountId=${account}&accountId=${otherAccount}`)).toEqual([e, d, c, b, a]);
      expect(await ids(`?goalId=${goal}&goalId=${otherGoal.toUpperCase()}`)).toEqual([c, b, a]);
      expect(await ids('?type=out')).toEqual([e, b]);
      expect(await ids(`?type=in&accountId=${account}`)).toEqual([d, a]);
      expect(await ids(`?goalId=${repeating}&cycleNo=1`)).toEqual([d]);
      expect(await ids(`?goalId=${repeating}&goalId=${repeating}&cycleNo=2`)).toEqual([e]);
      expect(await ids(`?goalId=${repeating}&cycleNo=3`)).toEqual([]);
      expect((await list('viewer', '?year=2024')).body).toEqual({
        items: [],
        total: 0,
        page: 1,
        pageSize: 10,
      });
    });

    it('takes 100 values of a filter', async () => {
      const id = await seed({ bookingDate: '2026-05-01' });
      const years = Array.from({ length: 100 }, (_, i) => `year=${2000 + i * 2}`).join('&');
      expect(await ids(`?${years}`)).toEqual([id]);
      const goals = Array.from({ length: 100 }, () => `goalId=${goal}`).join('&');
      expect(await ids(`?${goals}`)).toEqual([id]);
    });

    it.each<[string, string, Record<string, string>]>([
      ['a page of 0', '?page=0', { page: 'MIN' }],
      ['a page after the last one', '?page=1000001', { page: 'MAX' }],
      ['a page of 101', '?pageSize=101', { pageSize: 'MAX' }],
      ['a year before 2000', '?year=1999', { year: 'MIN' }],
      ['a year that is no number', '?year=2026&year=zwei', { year: 'IS_INT' }],
      ['an empty year', '?year=', { year: 'IS_INT' }],
      ['the month 13', '?month=13', { month: 'MAX' }],
      ['the month 0', '?month=0', { month: 'MIN' }],
      ['an account that is no UUID', '?accountId=1', { accountId: 'IS_UUID' }],
      ['an unknown type', '?type=transfer', { type: 'IS_IN' }],
      ['two types', '?type=in&type=out', { type: 'IS_IN' }],
      ['a cycle without a goal', '?cycleNo=1', { cycleNo: 'CYCLE_NEEDS_GOAL' }],
      ['the cycle 0', '?cycleNo=0', { cycleNo: 'MIN' }],
      ['an unknown filter', '?rateIds=1', { rateIds: 'UNKNOWN_FIELD' }],
      [
        '101 values',
        `?${Array.from({ length: 101 }, () => 'month=1').join('&')}`,
        { month: 'ARRAY_MAX_SIZE' },
      ],
    ])('refuses %s', async (_, query, errors) => {
      const response = await list('viewer', query);
      expect(response.status).toBe(400);
      expect(fieldCodes(response)).toEqual(errors);
    });

    it('needs exactly one goal for a cycle', async () => {
      const other = await seedGoal(t.app, hid, account);
      const response = await list('viewer', `?goalId=${goal}&goalId=${other}&cycleNo=1`);
      expect(response.status).toBe(400);
      expect(fieldCodes(response)).toEqual({ cycleNo: 'CYCLE_NEEDS_GOAL' });
    });

    it('answers 404 for a goal or account that the user cannot use as a filter', async () => {
      const foreign = await t.household();
      const foreignAccount = await seedAccount(t.app, foreign);
      for (const query of [
        `?goalId=${randomUUID()}`,
        `?goalId=${goal}&goalId=${await seedGoal(t.app, foreign, foreignAccount)}`,
        `?goalId=${account}`,
        `?accountId=${randomUUID()}`,
        `?accountId=${foreignAccount}`,
        `?accountId=${goal}`,
      ]) {
        const response = await list('viewer', query);
        expect([query, response.status]).toEqual([query, 404]);
        expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
      }
    });

    it('answers 404 for the filter by account to a member who cannot see the accounts', async () => {
      const household = await t.household({ balances: false });
      const accountId = await seedAccount(t.app, household);
      await seedBooking(t.app, household, await seedGoal(t.app, household, accountId));
      expect((await list('editor', '', household)).body).toMatchObject({ total: 1 });
      expect((await list('editor', `?accountId=${accountId}`, household)).status).toBe(404);
      expect((await list('admin', `?accountId=${accountId}`, household)).body).toMatchObject({
        total: 1,
      });
    });

    it.each(READERS)('answers %s with shared goals %s: %i', async (person, goals, status) => {
      const household = await t.household({ goals });
      expect((await list(person, '', household)).status).toBe(status);
    });

    it('needs a session', async () => {
      expect((await request(t.server).get(`/api/households/${hid}/bookings`)).status).toBe(401);
    });
  });

  describe('GET /api/households/:hid/bookings/years', () => {
    const years = (person: Person, householdId = hid) =>
      t.send(person, 'get', `/households/${householdId}/bookings/years`);

    it('answers the years with bookings, newest first', async () => {
      expect((await years('viewer')).body).toEqual([]);
      for (const bookingDate of [
        '2024-12-31',
        '2026-01-01',
        '2024-01-01',
        '2026-12-15',
        '2003-06-01',
      ]) {
        await seed({ bookingDate });
      }
      // Neither deleted bookings nor those of other households count.
      await seed({ bookingDate: '2025-05-05', deletedAt: t.clock.now() });
      const other = await t.household();
      await seedBooking(
        t.app,
        other,
        await seedGoal(t.app, other, await seedAccount(t.app, other)),
        {
          bookingDate: '2021-01-01',
        },
      );
      const response = await years('viewer');
      expect(response.status).toBe(200);
      expect(response.body).toEqual([2026, 2024, 2003]);
    });

    it.each(READERS)('answers %s with shared goals %s: %i', async (person, goals, status) => {
      expect((await years(person, await t.household({ goals }))).status).toBe(status);
    });

    it('needs a session', async () => {
      const path = `/api/households/${hid}/bookings/years`;
      expect((await request(t.server).get(path)).status).toBe(401);
    });
  });
});
