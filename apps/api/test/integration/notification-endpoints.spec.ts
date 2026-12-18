import { randomUUID } from 'node:crypto';
import { ErrorCode, type NotificationListResponse } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Person } from './account-support.js';
import { NotificationsTestApp } from './notification-support.js';
import { SAME_ORIGIN, cookieHeader } from './support.js';

const HOUR = 60 * 60 * 1000;

/**
 * GET /api/notifications, PATCH …/:id, POST …/read-all, and what a membership that ends does to
 * them (S18, ADR 0026).
 */
describe('notification endpoints', () => {
  const t = new NotificationsTestApp();
  let hid: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    await t.dataSource.query('DELETE FROM notification');
    hid = await t.household();
  });

  const list = async (person: Person) => {
    const response = await t.send(person, 'get', '/notifications');
    expect(response.status).toBe(200);
    return response.body as NotificationListResponse;
  };
  const ids = async (person: Person) => (await list(person)).items.map((item) => item.id);
  const readAtOf = async (id: string) =>
    (
      (await t.dataSource.query('SELECT read_at FROM notification WHERE id = $1', [id])) as {
        read_at: Date | null;
      }[]
    )[0]?.read_at ?? null;
  const ago = (hours: number) => new Date(t.clock.now().getTime() - hours * HOUR);
  const share = (householdId: string, column: string, on: boolean) =>
    t.dataSource.query(`UPDATE household SET ${column} = $2 WHERE id = $1`, [householdId, on]);

  describe('GET /api/notifications', () => {
    it('lists the own notifications of every household, newest first, with the unread count', async () => {
      const other = await t.household();
      const oldest = await t.seedNotification('viewer', hid, { createdAt: ago(3) });
      const target = { accountId: randomUUID() };
      const newest = await t.seedNotification('viewer', other, {
        kind: 'accountAttention',
        params: { accountName: 'Tagesgeld', date: '2026-11-14' },
        target,
        createdAt: ago(1),
      });
      const read = await t.seedNotification('viewer', hid, { createdAt: ago(2), readAt: ago(1) });
      await t.seedNotification('editor', hid);

      const body = await list('viewer');
      expect(body.unreadCount).toBe(2);
      expect(body.items.map((item) => item.id)).toEqual([newest, read, oldest]);
      expect(body.items[0]).toEqual({
        id: newest,
        householdId: other,
        kind: 'accountAttention',
        params: { accountName: 'Tagesgeld', date: '2026-11-14' },
        target,
        createdAt: ago(1).toISOString(),
        readAt: null,
      });
      expect(body.items[1]?.readAt).toBe(ago(1).toISOString());
    });

    it('is empty for a user without notifications', async () => {
      await t.seedNotification('viewer', hid);
      expect(await list('stranger')).toEqual({ items: [], unreadCount: 0 });
    });

    it('leaves out what the reader may no longer see, and does not count it', async () => {
      const goal = await t.seedNotification('viewer', hid, { kind: 'goalDue' });
      const rate = await t.seedNotification('viewer', hid, { kind: 'rateExecuted' });
      const account = await t.seedNotification('viewer', hid, { kind: 'accountAttention' });
      const adminRate = await t.seedNotification('admin', hid, { kind: 'rateExecuted' });

      await share(hid, 'share_rates', false);
      expect((await ids('viewer')).sort()).toEqual([goal, account].sort());
      await share(hid, 'share_goals', false);
      await share(hid, 'share_balances', false);
      expect(await list('viewer')).toEqual({ items: [], unreadCount: 0 });
      // Admins see every area.
      expect(await ids('admin')).toEqual([adminRate]);

      await share(hid, 'share_goals', true);
      await share(hid, 'share_rates', true);
      await share(hid, 'share_balances', true);
      expect((await ids('viewer')).sort()).toEqual([goal, rate, account].sort());
    });

    it('needs a signed-in session', async () => {
      const response = await request(t.server).get('/api/notifications');
      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
    });
  });

  describe('PATCH /api/notifications/:id', () => {
    it('marks the notification as read, once', async () => {
      const id = await t.seedNotification('viewer', hid);
      const other = await t.seedNotification('viewer', hid);
      const response = await t.send('viewer', 'patch', `/notifications/${id}`).send({ read: true });
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ id, readAt: t.clock.now().toISOString() });
      expect((await list('viewer')).unreadCount).toBe(1);

      t.clock.advance(HOUR);
      try {
        const again = await t.send('viewer', 'patch', `/notifications/${id}`).send({ read: true });
        expect(again.status).toBe(200);
        expect(again.body.readAt).toBe(ago(1).toISOString());
      } finally {
        t.clock.advance(-HOUR);
      }
      expect(await readAtOf(other)).toBeNull();
    });

    it.each<[string, unknown, Record<string, string>]>([
      ['read: false', { read: false }, { read: 'EQUALS' }],
      ['no body', {}, { read: 'EQUALS' }],
      ['an unknown field', { read: true, kind: 'goalDue' }, { kind: 'UNKNOWN_FIELD' }],
    ])('refuses %s and changes nothing', async (_, body, errors) => {
      const id = await t.seedNotification('viewer', hid);
      const response = await t.send('viewer', 'patch', `/notifications/${id}`).send(body as object);
      expect(response.status).toBe(400);
      expect(response.body.code).toBe(ErrorCode.VALIDATION_FAILED);
      expect(
        Object.fromEntries(
          Object.entries(response.body.errors as Record<string, { code: string }>).map(
            ([field, { code }]) => [field, code],
          ),
        ),
      ).toEqual(errors);
      expect(await readAtOf(id)).toBeNull();
    });

    it('answers 404 for another user’s notification, an unknown id and one that is hidden', async () => {
      const editors = await t.seedNotification('editor', hid);
      const strangers = await t.seedNotification('stranger', t.users.stranger.householdId);
      const hidden = await t.seedNotification('viewer', hid, { kind: 'accountAttention' });
      await share(hid, 'share_balances', false);
      const texts = new Set<string>();
      for (const id of [editors, strangers, hidden, randomUUID(), 'not-a-uuid']) {
        const response = await t
          .send('viewer', 'patch', `/notifications/${id}`)
          .send({ read: true });
        expect([id, response.status]).toEqual([id, 404]);
        expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
        texts.add(response.text);
      }
      expect(texts.size).toBe(1);
      for (const id of [editors, strangers, hidden]) expect(await readAtOf(id)).toBeNull();
    });

    it('needs a signed-in session and the CSRF token', async () => {
      const id = await t.seedNotification('viewer', hid);
      const signedOut = await request(t.server)
        .patch(`/api/notifications/${id}`)
        .set(SAME_ORIGIN)
        .send({ read: true });
      expect(signedOut.status).toBe(401);
      const withoutToken = await request(t.server)
        .patch(`/api/notifications/${id}`)
        .set({ ...SAME_ORIGIN, Cookie: cookieHeader(t.sessionOf('viewer').token) })
        .send({ read: true });
      expect(withoutToken.status).toBe(403);
      expect(withoutToken.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
      expect(await readAtOf(id)).toBeNull();
    });
  });

  describe('POST /api/notifications/read-all', () => {
    it('marks every notification the user sees as read, in every household', async () => {
      const other = await t.household();
      const first = await t.seedNotification('viewer', hid);
      const second = await t.seedNotification('viewer', other);
      const earlier = await t.seedNotification('viewer', hid, { readAt: ago(5) });
      const hidden = await t.seedNotification('viewer', other, { kind: 'accountAttention' });
      const editors = await t.seedNotification('editor', hid);
      await share(other, 'share_balances', false);

      const response = await t.send('viewer', 'post', '/notifications/read-all');
      expect(response.status).toBe(204);
      expect(await readAtOf(first)).toEqual(t.clock.now());
      expect(await readAtOf(second)).toEqual(t.clock.now());
      expect(await readAtOf(earlier)).toEqual(ago(5));
      expect(await readAtOf(hidden)).toBeNull();
      expect(await readAtOf(editors)).toBeNull();
      expect((await list('viewer')).unreadCount).toBe(0);
    });

    it('needs a signed-in session and the CSRF token', async () => {
      const id = await t.seedNotification('viewer', hid);
      expect(
        (await request(t.server).post('/api/notifications/read-all').set(SAME_ORIGIN)).status,
      ).toBe(401);
      const withoutToken = await request(t.server)
        .post('/api/notifications/read-all')
        .set({ ...SAME_ORIGIN, Cookie: cookieHeader(t.sessionOf('viewer').token) });
      expect(withoutToken.status).toBe(403);
      expect(await readAtOf(id)).toBeNull();
    });
  });

  describe('when a membership ends', () => {
    const count = async (person: Person, householdId: string) =>
      (
        (await t.dataSource.query(
          'SELECT count(*)::int AS n FROM notification WHERE user_id = $1 AND household_id = $2',
          [t.users[person].id, householdId],
        )) as [{ n: number }]
      )[0].n;

    it('deletes the notifications of that household of a member who leaves', async () => {
      const other = await t.household();
      await t.seedNotification('viewer', hid);
      await t.seedNotification('viewer', other);
      await t.seedNotification('editor', hid);
      expect((await t.send('viewer', 'post', `/households/${hid}/leave`)).status).toBe(204);
      expect([await count('viewer', hid), await count('viewer', other)]).toEqual([0, 1]);
      // The editor keeps theirs and is told that the viewer left (householdActivity).
      expect(await count('editor', hid)).toBe(2);
    });

    it('deletes them for a member who is removed', async () => {
      await t.seedNotification('viewer', hid);
      const response = await t.send(
        'admin',
        'delete',
        `/households/${hid}/members/${t.users.viewer.id}`,
      );
      expect(response.status).toBe(204);
      expect(await count('viewer', hid)).toBe(0);
      expect(await ids('viewer')).toEqual([]);
    });

    it('deletes them for everybody when the household is dissolved', async () => {
      await t.seedNotification('viewer', hid);
      await t.seedNotification('admin', hid);
      expect((await t.send('admin', 'delete', `/households/${hid}`)).status).toBe(204);
      expect([await count('viewer', hid), await count('admin', hid)]).toEqual([0, 0]);
    });
  });
});
