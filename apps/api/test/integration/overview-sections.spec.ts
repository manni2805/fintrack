import {
  ErrorCode,
  HOME_SECTIONS,
  type HomeSection,
  type OverviewResponse,
  type PageViews,
} from '@fintrack/shared';
import type { QueryRunner } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Person } from './account-support.js';
import { BookingsTestApp } from './booking-support.js';
import { seedAccount, seedBooking, seedGoal } from './support.js';

/** The fields of the answer that belong to each section. */
const PARTS = {
  keyFigures: ['balance', 'saved', 'paidIn'],
  goalsDue: ['goalsDue'],
  recentBookings: ['recentBookings'],
  depositsPerMonth: ['depositsPerMonth'],
  savedOverTime: ['savedOverTime'],
  ratesPerMonth: ['ratesPerMonth'],
} satisfies Record<HomeSection, (keyof OverviewResponse)[]>;

/** The overview follows what the user chose in “View” (B23). */
describe('the sections of the overview', () => {
  const t = new BookingsTestApp();
  let hid: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    const goal = await seedGoal(t.app, hid, await seedAccount(t.app, hid), {
      dueDate: '2027-07-01',
    });
    await seedBooking(t.app, hid, goal);
  });

  const choose = async (person: Person, home: Partial<PageViews['home']>, householdId = hid) => {
    const response = await t
      .send(person, 'patch', '/me/preferences')
      .send({ pageViews: { [householdId]: { home } } });
    expect(response.status).toBe(200);
  };
  const read = async (person: Person, householdId = hid): Promise<OverviewResponse> => {
    const response = await t.send(person, 'get', `/households/${householdId}/overview`);
    expect(response.status).toBe(200);
    return response.body as OverviewResponse;
  };
  const all = (visible: boolean) =>
    Object.fromEntries(HOME_SECTIONS.map((section) => [section, visible]));

  it('names the default sections while the user chose nothing', async () => {
    expect((await read('viewer')).sections).toEqual(['keyFigures', 'goalsDue', 'recentBookings']);
  });

  it('names the visible sections in the order of the page', async () => {
    await choose('viewer', { savedOverTime: true, goalsDue: false });
    expect((await read('viewer')).sections).toEqual([
      'keyFigures',
      'recentBookings',
      'savedOverTime',
    ]);
  });

  it.each(Object.entries(PARTS))('answers %s only while it is visible', async (section, parts) => {
    await choose('viewer', { ...all(false), [section]: true });
    const only = await read('viewer');
    expect(only.sections).toEqual([section]);
    for (const [field, value] of Object.entries(only)) {
      if (field === 'sections' || field === 'facts') continue;
      if ((parts as string[]).includes(field)) expect(value, field).not.toBeNull();
      else expect(value, field).toBeNull();
    }
    await choose('viewer', { ...all(true), [section]: false });
    const others = await read('viewer');
    for (const part of parts) expect(others[part], part).toBeNull();
  });

  it('takes the choice of this user in this household only', async () => {
    const other = await t.household();
    await choose('viewer', all(false));
    expect((await read('viewer')).saved).toBeNull();
    expect((await read('admin')).saved).not.toBeNull();
    expect((await read('viewer', other)).saved).not.toBeNull();
  });

  it('tells switched off from not shared', async () => {
    const hidden = await t.household({ goals: false, balances: true });
    await choose('viewer', { recentBookings: false }, hidden);
    // Visible, but the household does not share it; and switched off.
    expect(await read('viewer', hidden)).toMatchObject({
      sections: ['keyFigures', 'goalsDue'],
      goalsDue: null,
      recentBookings: null,
    });
  });

  it('leaves out everything about the goals for a member who cannot see them', async () => {
    const hidden = await t.household({ goals: false, rates: true, balances: true });
    await choose('viewer', all(true), hidden);
    const { sections, facts, balance, ...others } = await read('viewer', hidden);
    expect(sections).toEqual(HOME_SECTIONS);
    expect(facts).toEqual({ accountCount: 0, goalCount: null, hasSavings: null });
    expect(balance).not.toBeNull();
    expect(Object.values(others).filter((part) => part !== null)).toEqual([]);
  });

  it('answers 404 for another household, whatever is stored for it', async () => {
    await t.dataSource.query('UPDATE user_preferences SET page_views = $2 WHERE user_id = $1', [
      t.users.stranger.id,
      { [hid]: { home: all(true) } },
    ]);
    const response = await t.send('stranger', 'get', `/households/${hid}/overview`);
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND, params: {} });
  });

  it('is null in every field for a member with whom nothing is shared, whatever they chose', async () => {
    const hidden = await t.household({ goals: false, rates: true, balances: false });
    await choose('viewer', all(true), hidden);
    const { facts, ...parts } = await read('viewer', hidden);
    expect(Object.values(parts).every((part) => part === null)).toBe(true);
    expect(Object.values(facts).every((fact) => fact === null)).toBe(true);
  });

  it('only counts for the facts of what is switched off', async () => {
    await choose('viewer', all(false));
    const runner = t.dataSource.createQueryRunner();
    const query = vi.spyOn(Object.getPrototypeOf(runner) as QueryRunner, 'query');
    try {
      expect(await read('viewer')).toMatchObject({
        sections: [],
        facts: { accountCount: 1, goalCount: 1, hasSavings: true },
      });
      const statements = query.mock.calls.map(([sql]) => sql);
      expect(statements.join('\n')).toContain('page_views');
      const reading = statements.filter((sql) =>
        /\b(FROM|JOIN) "?(account|goal|booking|rate)\b/i.test(sql),
      );
      expect(reading).toHaveLength(2);
      for (const sql of reading) expect(sql).toMatch(/^\s*SELECT count\(/i);
    } finally {
      query.mockRestore();
      await runner.release();
    }
  });
});
