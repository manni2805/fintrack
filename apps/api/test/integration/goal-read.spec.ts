import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Person } from './account-support.js';
import { GoalsTestApp } from './goal-support.js';
import { seedAccount, seedBooking, seedGoal } from './support.js';
import { inTimeZone } from './time-zone.js';

describe('reading savings goals (S02, S03)', () => {
  // A due date is the same day in every time zone of the process (see calendar-date.spec.ts).
  inTimeZone('Pacific/Apia');
  const t = new GoalsTestApp();
  let hid: string;
  let account: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    account = await seedAccount(t.app, hid);
  });

  const list = (person: Person, householdId = hid) =>
    t.send(person, 'get', `/households/${householdId}/goals`);
  const read = (person: Person, id: string) => t.send(person, 'get', `/goals/${id}`);

  /** Who may read goals; a hidden area is like a missing one (ADR 0011). */
  const READERS: [Person, boolean, number][] = [
    ['admin', true, 200],
    ['admin', false, 200],
    ['editor', true, 200],
    ['editor', false, 404],
    ['viewer', true, 200],
    ['viewer', false, 404],
    ['stranger', true, 404],
  ];

  /** The goals can be shared without the accounts; then nobody learns where the money is. */
  const ACCOUNT_READERS: [Person, boolean, boolean][] = [
    ['admin', true, true],
    ['admin', false, true],
    ['editor', true, true],
    ['editor', false, false],
    ['viewer', true, true],
    ['viewer', false, false],
  ];

  describe('GET /api/households/:hid/goals', () => {
    it('lists by due date, without a date last, then by name without regard to case', async () => {
      const seed = (name: string, dueDate: string | null) =>
        seedGoal(t.app, hid, account, { name, dueDate });
      await seed('b ohne Datum', null);
      await seed('C später', '2027-01-01');
      await seed('a später', '2027-01-01');
      await seed('B später', '2027-01-01');
      await seed('Z überfällig', '2011-12-30');
      await seed('A ohne Datum', null);
      const other = await t.household();
      await seedGoal(t.app, other, await seedAccount(t.app, other));

      const response = await list('viewer');
      expect(response.status).toBe(200);
      expect(
        (response.body as { name: string; dueDate: string | null }[]).map((goal) => [
          goal.name,
          goal.dueDate,
        ]),
      ).toEqual([
        ['Z überfällig', '2011-12-30'],
        ['a später', '2027-01-01'],
        ['B später', '2027-01-01'],
        ['C später', '2027-01-01'],
        ['A ohne Datum', null],
        ['b ohne Datum', null],
      ]);
    });

    it('answers the saved amount of each goal', async () => {
      const amounts = [0, 1, 99_999_999_999, 123_456];
      const ids: string[] = [];
      for (const [index, savedCents] of amounts.entries()) {
        const id = await seedGoal(t.app, hid, account, { name: `Ziel ${index}` });
        ids.push(id);
        if (savedCents > 0) await seedBooking(t.app, hid, id, { amountCents: savedCents });
      }
      const response = await list('admin');
      expect(
        (response.body as { id: string; savedCents: number; cycleNo: number }[]).map(
          ({ id, savedCents, cycleNo }) => [ids.indexOf(id), savedCents, cycleNo],
        ),
      ).toEqual(amounts.map((savedCents, index) => [index, savedCents, 1]));
    });

    it('is empty without goals', async () => {
      const response = await list('admin');
      expect(response.status).toBe(200);
      expect(response.body).toEqual([]);
    });

    it.each(READERS)('answers %s with shared goals %s: %i', async (person, goals, status) => {
      const household = await t.household({ goals });
      expect((await list(person, household)).status).toBe(status);
    });

    it.each(ACCOUNT_READERS)(
      'shows %s with shared balances %s the account: %s',
      async (person, balances, visible) => {
        const household = await t.household({ balances });
        const accountId = await seedAccount(t.app, household);
        await seedGoal(t.app, household, accountId);
        const response = await list(person, household);
        expect(response.body).toMatchObject([{ accountId: visible ? accountId : null }]);
        if (!visible) expect(response.text).not.toContain(accountId);
      },
    );

    it('needs a session', async () => {
      expect((await request(t.server).get(`/api/households/${hid}/goals`)).status).toBe(401);
    });
  });

  describe('GET /api/goals/:id', () => {
    it('answers the goal and never who created it', async () => {
      const id = await seedGoal(t.app, hid, account, {
        name: 'Urlaub',
        icon: 'plane',
        targetCents: 240_000,
        dueDate: '2011-12-30',
        repeatRule: { type: 'custom', every: 2, unit: 'year' },
        createdBy: t.users.editor.id,
      });
      const response = await read('admin', id);
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        id,
        householdId: hid,
        accountId: account,
        name: 'Urlaub',
        icon: 'plane',
        targetCents: 240_000,
        dueDate: '2011-12-30',
        repeatRule: { type: 'custom', every: 2, unit: 'year' },
        cycleNo: 1,
        savedCents: 0,
        rates: { activeCount: 0, single: null },
        createdAt: t.clock.now().toISOString(),
      });
    });

    it('answers the saved amount of the current cycle', async () => {
      const id = await seedGoal(t.app, hid, account, {
        cycleNo: 3,
        repeatRule: { type: 'yearly' },
      });
      for (const [type, amountCents, values] of [
        ['in', 50_000, {}],
        ['in', 2_500, {}],
        ['out', 10_000, {}],
        ['in', 99_000, { deletedAt: t.clock.now() }],
        ['out', 40_000, { deletedAt: t.clock.now() }],
        ['in', 70_000, { cycleNo: 2 }],
        ['out', 70_000, { cycleNo: 2 }],
        ['in', 1_000, { cycleNo: 1 }],
      ] as const) {
        await seedBooking(t.app, hid, id, { type, amountCents, ...values });
      }
      await seedBooking(t.app, hid, await seedGoal(t.app, hid, account), { amountCents: 7 });
      const response = await read('viewer', id);
      expect(response.body).toMatchObject({ cycleNo: 3, savedCents: 42_500 });
      expect((await list('viewer')).body).toContainEqual(response.body);
    });

    it.each(READERS)('answers %s with shared goals %s: %i', async (person, goals, status) => {
      const household = await t.household({ goals });
      const id = await seedGoal(t.app, household, await seedAccount(t.app, household));
      expect((await read(person, id)).status).toBe(status);
    });

    it.each(ACCOUNT_READERS)(
      'shows %s with shared balances %s the account: %s',
      async (person, balances, visible) => {
        const household = await t.household({ balances });
        const accountId = await seedAccount(t.app, household);
        const id = await seedGoal(t.app, household, accountId);
        const response = await read(person, id);
        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({ accountId: visible ? accountId : null });
      },
    );

    it('answers the same 404 for another household, a missing and a malformed id', async () => {
      const id = await seedGoal(t.app, hid, account);
      for (const [person, path] of [
        ['stranger', id],
        ['admin', randomUUID()],
        ['admin', 'not-a-uuid'],
        // The id of a record of another kind.
        ['admin', account],
      ] as const) {
        const response = await read(person, path);
        expect(response.status).toBe(404);
        expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND, params: {} });
      }
    });

    it('needs a session', async () => {
      const id = await seedGoal(t.app, hid, account);
      expect((await request(t.server).get(`/api/goals/${id}`)).status).toBe(401);
    });
  });
});
