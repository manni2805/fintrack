import type { AdminLogEntry } from '@fintrack/shared';
import { ErrorCode } from '@fintrack/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LOG_PATH, idsOf, readLog, seedEvent } from './admin-log-support.js';
import { AdminTestApp } from './admin-support.js';

const PAGE = 30;
/** Ids that sort by `n`; the database orders by them where the times are the same. */
const idOf = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('the pages of the log', () => {
  const t = new AdminTestApp();

  beforeAll(() => t.start());
  afterAll(() => t.app.close());
  beforeEach(() => t.dataSource.query('DELETE FROM audit_event'));

  const at = (secondsAgo: number) => new Date(t.clock.now().getTime() - secondsAgo * 1000);
  const seed = (n: number, time: Date | string) =>
    seedEvent(t, { action: 'auth.signIn.failed', id: idOf(n), at: time });

  /** Every page from the first one on. */
  async function walk(): Promise<AdminLogEntry[][]> {
    const pages: AdminLogEntry[][] = [];
    let cursor: string | null = null;
    do {
      const page = await readLog(t, cursor === null ? {} : { cursor });
      pages.push(page.items);
      cursor = page.nextCursor;
    } while (cursor !== null && pages.length < 10);
    return pages;
  }

  it('have 30 entries, newest first, and every entry once', async () => {
    // The ids run against the times, so the order cannot come from them.
    for (let n = 0; n < 65; n++) await seed(n, at(n));
    const pages = await walk();
    expect(pages.map((items) => items.length)).toEqual([PAGE, PAGE, 5]);
    expect(pages.flatMap((items) => idsOf({ items }))).toEqual(
      Array.from({ length: 65 }, (_, n) => idOf(n)),
    );
  });

  it('end without a cursor, also with exactly 30 entries and with none', async () => {
    expect(await readLog(t)).toEqual({ items: [], nextCursor: null });
    for (let n = 0; n < PAGE; n++) await seed(n, at(n));
    const page = await readLog(t);
    expect(page.items).toHaveLength(PAGE);
    expect(page.nextCursor).toBeNull();
  });

  it('go on by the id where many events have the same time', async () => {
    for (let n = 0; n < 65; n++) await seed(n, at(0));
    expect((await walk()).flatMap((items) => idsOf({ items }))).toEqual(
      Array.from({ length: 65 }, (_, n) => idOf(64 - n)),
    );
  });

  it('tell times apart that differ only in microseconds', async () => {
    for (let n = 0; n < 40; n++) {
      await seed(n, `2026-12-22T08:00:00.123${String(999 - n)}Z`);
    }
    expect((await walk()).flatMap((items) => idsOf({ items }))).toEqual(
      Array.from({ length: 40 }, (_, n) => idOf(n)),
    );
  });

  it('do not move when events come and go, not even without the last entry', async () => {
    for (let n = 0; n < 40; n++) await seed(n, at(n + 10));
    const first = await readLog(t);
    await seed(100, at(0));
    await seed(101, at(5));
    // The entry the cursor names, one before it and one after it.
    await t.dataSource.query('DELETE FROM audit_event WHERE id = ANY($1)', [
      [idOf(PAGE - 1), idOf(3), idOf(PAGE)],
    ]);
    const second = await readLog(t, { cursor: first.nextCursor! });
    expect(idsOf(second)).toEqual(Array.from({ length: 9 }, (_, n) => idOf(PAGE + 1 + n)));
    expect(second.nextCursor).toBeNull();
  });

  it('end where the retention has caught up with the cursor', async () => {
    for (let n = 0; n < 31; n++) await seed(n, at(n));
    const { nextCursor } = await readLog(t);
    const now = t.clock.now();
    t.clock.advance(181 * 24 * 60 * 60 * 1000);
    try {
      const session = await t.signIn(t.admin);
      const response = await t.call(
        { method: 'get', path: `${LOG_PATH}?cursor=${nextCursor}` },
        session,
      );
      expect(response.body).toEqual({ items: [], nextCursor: null });
    } finally {
      t.clock.set(now);
    }
  });

  it.each([
    ['an empty cursor', 'cursor='],
    ['a cursor nobody gave out', 'cursor=page-2'],
    ['two cursors', 'cursor=a&cursor=b'],
  ])('refuse %s', async (_, query) => {
    const response = await t.call({ method: 'get', path: `${LOG_PATH}?${query}` });
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      code: ErrorCode.VALIDATION_FAILED,
      errors: { cursor: { code: 'MATCHES' } },
    });
  });

  it.each([
    ['page', 'page=2'],
    ['cursor[at]', 'cursor[at]=2026-12-22'],
  ])('refuse a parameter that does not exist: %s', async (field, query) => {
    const response = await t.call({ method: 'get', path: `${LOG_PATH}?${query}` });
    expect(response.status).toBe(400);
    expect(response.body).toHaveProperty(['errors', field, 'code'], 'UNKNOWN_FIELD');
  });
});
