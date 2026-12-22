import { randomUUID } from 'node:crypto';
import {
  DEFAULT_PAGE_VIEWS,
  ErrorCode,
  PAGE_SECTIONS,
  type PageKey,
  type PreferencesResponse,
} from '@fintrack/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Person } from './account-support.js';
import { BookingsTestApp } from './booking-support.js';
import { type RowLock, whileLocked } from './locks.js';

/** Which sections of a page are visible (B23), in `GET` and `PATCH /api/me/preferences`. */
describe('the visible sections of the pages', () => {
  const t = new BookingsTestApp();
  let hid: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    await t.dataSource.query(`UPDATE user_preferences SET page_views = '{}'`);
    hid = await t.household();
  });

  const read = async (person: Person) =>
    ((await t.send(person, 'get', '/me/preferences')).body as PreferencesResponse).pageViews;
  const patch = (person: Person, pageViews: unknown) =>
    t.send(person, 'patch', '/me/preferences').send({ pageViews });
  const stored = async (person: Person) => {
    const [row] = (await t.dataSource.query(
      'SELECT page_views FROM user_preferences WHERE user_id = $1',
      [t.users[person].id],
    )) as { page_views: unknown }[];
    return row?.page_views;
  };
  const home = (changes: Partial<(typeof DEFAULT_PAGE_VIEWS)['home']>) => ({
    ...DEFAULT_PAGE_VIEWS,
    home: { ...DEFAULT_PAGE_VIEWS.home, ...changes },
  });

  it('answers the defaults for every household of the user, and for no other', async () => {
    const views = await read('viewer');
    expect(views[hid]).toEqual(DEFAULT_PAGE_VIEWS);
    expect(views[t.users.viewer.householdId]).toEqual(DEFAULT_PAGE_VIEWS);
    expect(views).not.toHaveProperty(t.users.admin.householdId);
    expect(await read('stranger')).not.toHaveProperty(hid);
  });

  it('changes the sections sent and stores only what the user chose', async () => {
    const own = t.users.viewer.householdId;
    const first = await patch('viewer', { [hid]: { home: { goalsDue: false } } });
    expect(first.status).toBe(200);
    expect(first.body.pageViews[hid]).toEqual(home({ goalsDue: false }));
    const second = await patch('viewer', {
      [hid]: { home: { savedOverTime: true } },
      [own]: { home: { ratesPerMonth: true } },
    });
    expect(second.body.pageViews).toMatchObject({
      [hid]: home({ goalsDue: false, savedOverTime: true }),
      [own]: home({ ratesPerMonth: true }),
    });
    expect(await read('viewer')).toEqual(second.body.pageViews);
    expect(await stored('viewer')).toEqual({
      [hid]: { home: { goalsDue: false, savedOverTime: true } },
      [own]: { home: { ratesPerMonth: true } },
    });
    // Another member of the same household keeps their own view.
    expect((await read('admin'))[hid]).toEqual(DEFAULT_PAGE_VIEWS);
  });

  it.each(Object.keys(PAGE_SECTIONS) as PageKey[])('knows every section of %s', async (page) => {
    const all = Object.fromEntries(
      Object.entries(DEFAULT_PAGE_VIEWS[page]).map(([section, on]) => [section, !on]),
    );
    expect(Object.keys(all)).toEqual([...PAGE_SECTIONS[page]]);
    const response = await patch('viewer', { [hid]: { [page]: all } });
    expect(response.body.pageViews[hid]).toEqual({ ...DEFAULT_PAGE_VIEWS, [page]: all });
  });

  describe.each([
    ['account', 'goals', 'recentBookings'],
    ['exemption', 'usage', 'orders'],
  ] as const)('of the page %s', (page, first, second) => {
    it('are merged and put back without touching the other pages', async () => {
      await patch('viewer', { [hid]: { home: { goalsDue: false }, [page]: { [first]: false } } });
      const merged = await patch('viewer', { [hid]: { [page]: { [second]: false } } });
      expect(merged.body.pageViews[hid]).toEqual({
        ...home({ goalsDue: false }),
        [page]: { ...DEFAULT_PAGE_VIEWS[page], [first]: false, [second]: false },
      });
      expect(await stored('viewer')).toEqual({
        [hid]: { home: { goalsDue: false }, [page]: { [first]: false, [second]: false } },
      });

      const reset = await patch('viewer', { [hid]: { [page]: null } });
      expect(reset.body.pageViews[hid]).toEqual(home({ goalsDue: false }));
      expect(await stored('viewer')).toEqual({ [hid]: { home: { goalsDue: false } } });
    });

    it('refuse a section of another page, and nothing is stored', async () => {
      const response = await patch('viewer', {
        [hid]: { [page]: { [first]: false, keyFigures: false } },
      });
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: { [`pageViews.${hid}.${page}.keyFigures`]: { code: 'UNKNOWN_FIELD' } },
      });
      expect(await stored('viewer')).toEqual({});
    });

    it('are 404 for a household the user is not in, and nothing is stored', async () => {
      const response = await patch('stranger', {
        [t.users.stranger.householdId]: { [page]: { [first]: false } },
        [hid]: { [page]: { [first]: false } },
      });
      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND, params: {} });
      expect(await stored('stranger')).toEqual({});
    });
  });

  it('puts a page back to the defaults with null, and only that one', async () => {
    const own = t.users.viewer.householdId;
    const choice = { home: { goalsDue: false } };
    await patch('viewer', { [hid]: choice, [own]: choice });
    const response = await patch('viewer', { [hid]: { home: null } });
    expect(response.body.pageViews).toMatchObject({
      [hid]: DEFAULT_PAGE_VIEWS,
      [own]: home({ goalsDue: false }),
    });
    expect(await stored('viewer')).toEqual({ [own]: choice });
  });

  it('takes a household id in capital letters', async () => {
    await patch('viewer', { [hid.toUpperCase()]: { home: { goalsDue: false } } });
    expect(await stored('viewer')).toEqual({ [hid]: { home: { goalsDue: false } } });
  });

  it.each([
    ['nothing', {}],
    ['no page', () => ({ [hid]: {} })],
    ['no section', () => ({ [hid]: { home: {} } })],
  ])('changes nothing for a request with %s', async (_what, body) => {
    await patch('viewer', { [hid]: { home: { goalsDue: false } } });
    const response = await patch('viewer', typeof body === 'function' ? body() : body);
    expect(response.status).toBe(200);
    expect(await stored('viewer')).toEqual({ [hid]: { home: { goalsDue: false } } });
  });

  it('keeps the changes of two devices that are sent at the same time', async () => {
    const lock: RowLock = [
      'SELECT 1 FROM user_preferences WHERE user_id = $1 FOR UPDATE',
      [t.users.viewer.id],
    ];
    const responses = await whileLocked(t.dataSource, lock, [
      () => patch('viewer', { [hid]: { home: { goalsDue: false } } }),
      () => patch('viewer', { [hid]: { home: { savedOverTime: true } } }),
    ]);
    expect(responses.map(({ status }) => status)).toEqual([200, 200]);
    expect((await read('viewer'))[hid]).toEqual(home({ goalsDue: false, savedOverTime: true }));
  });

  it('answers 404 for a household the user is not in, and changes nothing', async () => {
    for (const id of [hid, t.users.admin.householdId, randomUUID()]) {
      const response = await t.send('stranger', 'patch', '/me/preferences').send({
        theme: 'dark',
        pageViews: {
          [t.users.stranger.householdId]: { home: { goalsDue: false } },
          [id]: { home: { goalsDue: false } },
        },
      });
      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND, params: {} });
    }
    expect(await stored('stranger')).toEqual({});
    expect((await t.send('stranger', 'get', '/me/preferences')).body.theme).toBe('system');
  });

  it('forgets the households the user has left', async () => {
    const choice = { home: { goalsDue: false } };
    const left = await t.household();
    await patch('viewer', { [left]: choice });
    expect((await t.send('viewer', 'post', `/households/${left}/leave`)).status).toBe(204);
    expect(await read('viewer')).not.toHaveProperty(left);
    // The next change removes what is left of it, and of a household that no longer exists.
    await t.dataSource.query(
      `UPDATE user_preferences SET page_views = page_views || $2::jsonb WHERE user_id = $1`,
      [t.users.viewer.id, { [randomUUID()]: choice }],
    );
    await patch('viewer', { [hid]: choice });
    expect(await stored('viewer')).toEqual({ [hid]: choice });
  });

  it.each<[string, (id: string) => unknown, (id: string) => string, string]>([
    [
      'an unknown section',
      (id) => ({ [id]: { home: { forecast: true } } }),
      (id) => `pageViews.${id}.home.forecast`,
      'UNKNOWN_FIELD',
    ],
    [
      'an unknown page',
      (id) => ({ [id]: { goals: {} } }),
      (id) => `pageViews.${id}.goals`,
      'UNKNOWN_FIELD',
    ],
    [
      'a section that is no boolean',
      (id) => ({ [id]: { home: { goalsDue: 'no' } } }),
      (id) => `pageViews.${id}.home.goalsDue`,
      'IS_BOOLEAN',
    ],
    [
      'a section that is null',
      (id) => ({ [id]: { home: { goalsDue: null } } }),
      (id) => `pageViews.${id}.home.goalsDue`,
      'IS_BOOLEAN',
    ],
    [
      'a page that is no object',
      (id) => ({ [id]: { home: true } }),
      (id) => `pageViews.${id}.home`,
      'IS_OBJECT',
    ],
    [
      'a household that is no object',
      (id) => ({ [id]: true }),
      (id) => `pageViews.${id}`,
      'NESTED_VALIDATION',
    ],
    ['a key that is no id', () => ({ home: {} }), () => 'pageViews', 'IS_UUID'],
    ['no object', () => null, () => 'pageViews', 'IS_OBJECT'],
    ['a list', () => [], () => 'pageViews', 'IS_OBJECT'],
  ])('refuses %s', async (_what, body, field, code) => {
    const response = await patch('viewer', body(hid));
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      code: ErrorCode.VALIDATION_FAILED,
      errors: { [field(hid)]: { code } },
    });
    expect(await stored('viewer')).toEqual({});
  });
});
