import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NotificationsService } from '../../src/notifications/notifications.service.js';
import { RatesRun } from '../../src/rates/rates-run.js';
import { vapidClaims } from '../push-decryption.js';
import { TestDevice } from '../push-support.js';
import { PushTestApp } from './push-app-support.js';
import {
  captureLogs,
  seedAccount,
  seedGoal,
  seedRate,
  seedUser,
  setDeactivated,
  signIn,
  withSession,
} from './support.js';

const DAY = 24 * 60 * 60 * 1000;

/** Who gets which message, and when none leaves the server (ADR 0031). */
describe('the delivery of Web Push', () => {
  const t = new PushTestApp();
  let hid: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    await t.reset();
    hid = await t.household();
    await t.dataSource.query(`UPDATE user_preferences SET language_code = 'de'`);
  });

  const count = () => t.service.received.length;

  it('sends a new notification to the devices of each member, encrypted and signed', async () => {
    const [viewer, editor] = [await t.device('viewer'), await t.device('editor')];
    await t.tell(hid);
    const stored = await t.storedNotifications();
    for (const [person, device] of [
      ['viewer', viewer],
      ['editor', editor],
    ] as const) {
      const id = stored.find((row) => row.userId === t.users[person].id)?.id;
      expect(t.messages(device)).toEqual([
        {
          notification: {
            title: expect.any(String),
            body: expect.stringContaining('Urlaub'),
            tag: id,
            lang: 'de',
            data: {
              id,
              path: '/notifications',
              onActionClick: {
                default: { operation: 'navigateLastFocusedOrOpen', url: '/notifications' },
              },
            },
          },
        },
      ]);
    }
    expect(count()).toBe(2);
    const { headers, body } = t.service.received[0]!;
    expect(vapidClaims(String(headers.authorization), t.vapid.publicKey)).toMatchObject({
      aud: 'https://fcm.googleapis.com',
    });
    expect(body.includes('Urlaub')).toBe(false);
  });

  it('follows a write of the web app, but not to the person who made it', async () => {
    const [admin, viewer, editor] = [
      await t.device('admin'),
      await t.device('viewer'),
      await t.device('editor'),
    ];
    const path = `/households/${hid}/members/${t.users.editor.id}`;
    await t.send('admin', 'patch', path).send({ canEdit: false }).expect(200);
    await t.delivered();
    expect(t.texts(admin)).toEqual([]);
    expect(t.texts(viewer)).toHaveLength(1);
    expect(t.texts(editor)).toHaveLength(1);
    // The one it is about is addressed.
    expect(t.texts(editor)).not.toEqual(t.texts(viewer));
  });

  it('uses the language and the lock screen level of each user', async () => {
    const devices = [await t.device('admin'), await t.device('editor'), await t.device('viewer')];
    await t.setNotifications('admin', { lockScreen: 'full' });
    await t.setNotifications('viewer', { lockScreen: 'minimal' });
    await t.dataSource.query(
      `UPDATE user_preferences SET language_code = 'en' WHERE user_id = $1`,
      [t.users.editor.id],
    );
    await t.tell(hid);
    const [full, noAmounts, minimal] = devices.map((device) => t.texts(device)[0]);
    expect(full).toMatch(/Urlaub/);
    expect(full).toMatch(/540/);
    expect(noAmounts).toMatch(/Urlaub/);
    expect(noAmounts).not.toMatch(/540|€/);
    expect(minimal).toBe('Neue Mitteilung |');
    expect(t.messages(devices[1]!)[0]?.notification.lang).toBe('en');
    // The length does not tell the levels apart.
    expect(new Set(t.service.received.map(({ body }) => body.length)).size).toBe(1);
  });

  it('leaves out the year of a date by the day of the household', async () => {
    const device = await t.device('viewer');
    const before = t.clock.now();
    // Already 2026 in Tokyo, still 2025 in Berlin.
    t.clock.set(new Date('2025-12-31T18:00:00Z'));
    const about = {
      kind: 'accountAttention',
      params: { accountName: 'Tagesgeld', date: '2026-01-05' },
    } as const;
    await t.tell(hid, about);
    await t.delivered();
    await t.dataSource.query(`UPDATE household SET time_zone = 'Asia/Tokyo' WHERE id = $1`, [hid]);
    await t.tell(hid, { ...about, subjectId: hid });
    await t.delivered();
    t.clock.set(before);
    const [berlin, tokyo] = t.texts(device);
    expect(berlin).toContain('5. Januar 2026');
    expect(tokyo).toMatch(/5\. Januar(?! 2026)/);
  });

  it('sends nothing when the transaction is rolled back', async () => {
    await t.device('viewer');
    const failing = t.dataSource.transaction(async (manager) => {
      await t.app
        .get(NotificationsService)
        .adminActivity(manager, t.users.viewer.id, 'roleReceived');
      throw new Error('rolled back');
    });
    await expect(failing).rejects.toThrow('rolled back');
    await t.delivered();
    expect(count()).toBe(0);
  });

  it('sends nothing twice when the same thing is told again', async () => {
    const device = await t.device('viewer');
    const same = { subjectId: '0197f0a0-0000-7000-8000-000000000001' };
    await t.tell(hid, same);
    await t.tell(hid, same);
    expect(t.texts(device)).toHaveLength(1);
  });

  describe('sends nothing', () => {
    let device: TestDevice;

    beforeEach(async () => {
      device = await t.device('viewer');
    });

    /** Makes the notification, changes something and only then lets the delivery start. */
    const tellThen = async (change: () => Promise<unknown>) => {
      await t.dataSource.transaction(async (manager) => {
        await t.app.get(NotificationsService).notify(manager, hid, [
          {
            kind: 'goalReached',
            subjectId: '0197f0a0-0000-7000-8000-000000000002',
            aboutDate: '2026-12-14',
            params: { goalName: 'Urlaub', amountCents: 54_000 },
            target: {},
          },
        ]);
        // As if it had happened right after the commit: the transaction does not see it.
        await change();
      });
      await t.delivered();
      expect(await t.storedNotifications()).not.toEqual([]);
    };

    it('after signing out', async () => {
      const session = await signIn(t.server, t.users.viewer, '198.51.100.7');
      const second = new TestDevice();
      await request(t.server)
        .post('/api/push/subscription')
        .set(withSession(session))
        .send(second.subscription)
        .expect(204);
      await t.tell(hid);
      expect([t.texts(device).length, t.texts(second).length]).toEqual([1, 1]);
      await request(t.server).post('/api/auth/logout').set(withSession(session)).expect(204);
      await t.tell(hid);
      expect([t.texts(device).length, t.texts(second).length]).toEqual([2, 1]);
    });

    it('for a session that has expired', async () => {
      const now = t.clock.now();
      t.clock.advance(15 * DAY);
      try {
        await t.tell(hid);
      } finally {
        t.clock.set(now);
      }
      expect(count()).toBe(0);
    });

    it('to a deactivated account, even if a session is left', async () => {
      await setDeactivated(t.dataSource, t.users.viewer.id);
      await t.tell(hid);
      await setDeactivated(t.dataSource, t.users.viewer.id, false);
      expect(count()).toBe(0);
    });

    it('about an area that is hidden by now', async () => {
      await tellThen(() =>
        t.dataSource.query('UPDATE household SET share_goals = false WHERE id = $1', [hid]),
      );
      expect(count()).toBe(0);
    });

    it('of a kind that is switched off by now', async () => {
      await tellThen(() => t.setNotifications('viewer', { goalReached: false }));
      expect(count()).toBe(0);
    });

    it('that was not made for the user at all', async () => {
      await t.setNotifications('viewer', { goalReached: false });
      await t.tell(hid);
      const other = await t.household();
      await t.dataSource.query(
        'DELETE FROM household_member WHERE household_id = $1 AND user_id = $2',
        [other, t.users.viewer.id],
      );
      await t.tell(other);
      expect(count()).toBe(0);
    });
  });

  it('sends the notifications of the administration, which cannot be switched off', async () => {
    const device = await t.device('viewer');
    await t.dataSource.transaction((manager) =>
      t.app.get(NotificationsService).adminActivity(manager, t.users.viewer.id, 'roleReceived'),
    );
    await t.delivered();
    expect(t.texts(device)).toHaveLength(1);
  });

  it('gives a shared browser only the messages of the user who registered last', async () => {
    const shared = await t.device('viewer');
    await t.tell(hid);
    await t.device('stranger', shared);
    await t.tell(hid);
    expect(t.texts(shared)).toHaveLength(1);
  });

  describe('at most three messages of one batch', () => {
    it('for one request', async () => {
      const device = await t.device('viewer');
      await t.tell(hid, {}, 3);
      expect(t.texts(device)).toHaveLength(3);
      t.service.reset();
      await t.tell(hid, {}, 4);
      expect(t.texts(device)).toEqual(['4 neue Mitteilungen | Öffne FinTrack, um sie zu lesen.']);
      expect(t.messages(device)[0]?.notification.data).toMatchObject({
        id: null,
        path: '/notifications',
      });
    });

    it('for the daily run with all its transactions', async () => {
      const device = await t.device('viewer');
      const account = await seedAccount(t.app, hid);
      for (let n = 0; n < 5; n += 1) {
        await seedRate(t.app, hid, await seedGoal(t.app, hid, account, { targetCents: 900_000 }));
      }
      await t.app.get(RatesRun).daily();
      await t.delivered();
      expect(t.texts(device)).toEqual(['5 neue Mitteilungen | Öffne FinTrack, um sie zu lesen.']);
    });
  });

  describe('a push service that does not take it', () => {
    it('removes a device that is gone (410) and only that one', async () => {
      const [gone, other] = [await t.device('viewer'), await t.device('editor')];
      t.service.answerOf.set(gone.endpoint, { status: 410 });
      await t.tell(hid, {}, 2);
      expect(await t.dataSource.query('SELECT endpoint FROM push_subscription')).toEqual([
        { endpoint: other.endpoint },
      ]);
      // The second message was not tried any more.
      expect(t.texts(gone)).toHaveLength(1);
      expect(t.texts(other)).toHaveLength(2);
    });

    it('does not fail or delay the write', async () => {
      const device = await t.device('viewer');
      t.service.answerOf.set(device.endpoint, { status: 403 });
      t.service.delay = 1500;
      const path = `/households/${hid}/members/${t.users.editor.id}`;
      await t.send('admin', 'patch', path).send({ canEdit: false }).expect(200);
      // The answer was here before the push service had answered.
      expect(await t.dataSource.query('SELECT 1 FROM notification')).not.toEqual([]);
      await t.delivered();
      expect(t.texts(device)).toHaveLength(1);
      expect(await t.dataSource.query('SELECT 1 FROM push_subscription')).toHaveLength(1);
    });

    it('logs counts and error classes, never an address, a key, a name or a text', async () => {
      const [viewer, editor] = [await t.device('viewer'), await t.device('editor')];
      t.service.answerOf.set(viewer.endpoint, { status: 403 });
      const logs = await captureLogs(() => t.tell(hid));
      const line = logs
        .split('\n')
        .filter((entry) => entry.includes('Web Push delivery'))
        .map((entry) => JSON.parse(entry) as { params: unknown });
      expect(line.map(({ params }) => params)).toEqual([
        { accepted: 1, gone: 0, failed: 1, errors: { HTTP_403: 1 } },
      ]);
      for (const secret of [
        'fcm.googleapis.com',
        viewer.endpoint,
        viewer.subscription.keys.p256dh,
        editor.subscription.keys.auth,
        t.vapid.privateKey,
        t.users.viewer.id,
        'Urlaub',
      ]) {
        expect(logs).not.toContain(secret);
      }
    });
  });

  it('serves a few users at once and not all', async () => {
    for (let n = 0; n < 7; n += 1) {
      const user = await seedUser(t.app, { email: `many-${n}@example.org` });
      await t.dataSource.query(
        "INSERT INTO household_member (household_id, user_id, role) VALUES ($1, $2, 'member')",
        [hid, user.id],
      );
      const session = await signIn(t.server, user, `198.51.100.${n + 20}`);
      await request(t.server)
        .post('/api/push/subscription')
        .set(withSession(session))
        .send(new TestDevice().subscription)
        .expect(204);
    }
    t.service.delay = 300;
    await t.tell(hid);
    expect(count()).toBe(7);
    expect(t.service.mostAtOnce).toBeGreaterThan(1);
    expect(t.service.mostAtOnce).toBeLessThanOrEqual(4);
  });
});
