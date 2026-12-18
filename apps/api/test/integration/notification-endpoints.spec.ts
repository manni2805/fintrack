import { randomUUID } from 'node:crypto';
import { ErrorCode, type NotificationListResponse } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Person } from './account-support.js';
import { NotificationsTestApp } from './notification-support.js';

const HOUR = 60 * 60 * 1000;

/** GET /api/notifications and what a membership that ends does to them (S18, ADR 0026). */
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
      expect(await count('editor', hid)).toBe(1);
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
