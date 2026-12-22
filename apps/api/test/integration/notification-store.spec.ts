import { randomUUID } from 'node:crypto';
import { NOTIFICATIONS_KEPT, type HouseholdNotificationKind } from '@fintrack/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lockHousehold } from '../../src/households/access/household-access.js';
import type { Notification } from '../../src/notifications/notification.entity.js';
import {
  type NotificationDraft,
  NotificationsService,
} from '../../src/notifications/notifications.service.js';
import { NotificationsTestApp } from './notification-support.js';

/** Who gets a notification, once, and how many are kept (ADR 0026). */
describe('making notifications', () => {
  const t = new NotificationsTestApp();
  let service: NotificationsService;

  beforeAll(async () => {
    await t.start();
    service = t.app.get(NotificationsService);
  });
  afterAll(() => t.stop());

  const draft = (kind: HouseholdNotificationKind, values: Partial<NotificationDraft> = {}) => ({
    kind,
    subjectId: randomUUID(),
    aboutDate: '2026-12-14',
    params: { goalName: 'Urlaub', amountCents: 4_500 },
    target: { goalId: randomUUID() },
    ...values,
  });

  /** Makes notifications as a producer does: in a transaction under the household lock. */
  const notify = (householdId: string, ...drafts: NotificationDraft[]) =>
    t.dataSource.transaction(async (manager) => {
      await lockHousehold(manager, householdId);
      return service.notify(manager, householdId, drafts);
    });

  /** Who got a notification of the draft. */
  const recipients = async (householdId: string, subjectId: string) =>
    t.people(
      (await t.storedNotifications()).filter(
        (row) => row.householdId === householdId && row.subjectId === subjectId,
      ),
    );

  it('goes to every member who may see the area, with what the draft says', async () => {
    const hid = await t.household();
    const goalReached = draft('goalReached');
    expect(await notify(hid, goalReached)).toBe(3);
    expect(await recipients(hid, goalReached.subjectId)).toEqual(['admin', 'editor', 'viewer']);
    const [row] = (await t.storedNotifications()).filter(
      (r) => r.subjectId === goalReached.subjectId,
    );
    expect(row).toMatchObject<Partial<Notification>>({
      householdId: hid,
      kind: 'goalReached',
      aboutDate: '2026-12-14',
      params: { goalName: 'Urlaub', amountCents: 4_500 },
      target: goalReached.target,
      createdAt: t.clock.now(),
      readAt: null,
    });
  });

  it('leaves out the user who did it', async () => {
    const hid = await t.household();
    const reached = draft('goalReached', { exceptUserId: t.users.editor.id });
    await notify(hid, reached);
    expect(await recipients(hid, reached.subjectId)).toEqual(['admin', 'viewer']);
  });

  it.each<[string, Parameters<NotificationsTestApp['household']>[0], HouseholdNotificationKind]>([
    ['goals', { goals: false }, 'goalDue'],
    ['goals', { goals: false }, 'goalReached'],
    ['goals', { goals: false }, 'rateExecuted'],
    ['rates', { rates: false }, 'rateExecuted'],
    ['rates', { rates: false }, 'rateReminder'],
    ['accounts', { balances: false }, 'accountAttention'],
  ])('goes only to admins while the %s are not shared: %s', async (_, sharing, kind) => {
    const hid = await t.household(sharing);
    const made = draft(kind, { daysAhead: 1 });
    await notify(hid, made);
    expect(await recipients(hid, made.subjectId)).toEqual(['admin']);
  });

  it('goes only to users who have the kind switched on', async () => {
    const hid = await t.household();
    await t.setNotifications('viewer', { goalReached: false });
    try {
      const reached = draft('goalReached');
      await notify(hid, reached);
      expect(await recipients(hid, reached.subjectId)).toEqual(['admin', 'editor']);
    } finally {
      await t.setNotifications('viewer', {});
    }
  });

  it('reminds each user as many days ahead as they chose', async () => {
    const hid = await t.household();
    await t.setNotifications('editor', { rateReminder: { on: true, lead: 3 } });
    await t.setNotifications('viewer', { rateReminder: { on: false, lead: 7 } });
    try {
      const inThreeDays = draft('rateReminder', { daysAhead: 3 });
      const tomorrow = draft('rateReminder', { daysAhead: 1 });
      // The default lead time of goals is 7 days.
      const goalInSeven = draft('goalDue', { daysAhead: 7 });
      await notify(hid, inThreeDays, tomorrow, goalInSeven);
      expect(await recipients(hid, inThreeDays.subjectId)).toEqual(['editor']);
      expect(await recipients(hid, tomorrow.subjectId)).toEqual(['admin', 'editor']);
      expect(await recipients(hid, goalInSeven.subjectId)).toEqual(['admin', 'editor', 'viewer']);
    } finally {
      await t.setNotifications('editor', {});
      await t.setNotifications('viewer', {});
    }
  });

  it('makes a notification once per user, kind, subject and day', async () => {
    const hid = await t.household();
    const reached = draft('goalReached');
    expect(await notify(hid, reached)).toBe(3);
    expect(await notify(hid, reached, { ...reached })).toBe(0);
    expect(await notify(hid, { ...reached, aboutDate: '2026-12-15' })).toBe(3);
    expect(
      (await t.storedNotifications()).filter((r) => r.subjectId === reached.subjectId),
    ).toHaveLength(6);
  });

  it(`keeps the newest ${NOTIFICATIONS_KEPT} of each user`, async () => {
    const hid = await t.household();
    const other = await t.household();
    const viewer = t.users.viewer.id;
    // Older ones, made in another household of the user.
    for (let index = 0; index < NOTIFICATIONS_KEPT; index += 1) {
      await t.seedNotification('viewer', other, {
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)),
      });
    }
    const oldest = (await t.storedNotifications()).filter((row) => row.userId === viewer)[0]!;
    await notify(hid, draft('goalReached'));
    const kept = (await t.storedNotifications()).filter((row) => row.userId === viewer);
    expect(kept).toHaveLength(NOTIFICATIONS_KEPT);
    expect(kept.map((row) => row.id)).not.toContain(oldest.id);
    expect(kept.some((row) => row.householdId === hid)).toBe(true);
    // The others had fewer and keep all of theirs.
    expect(
      (await t.storedNotifications()).filter((row) => row.userId === t.users.admin.id).length,
    ).toBeLessThan(NOTIFICATIONS_KEPT);
  });

  it('never waits for notifications another transaction holds, and prunes them later', async () => {
    const hid = await t.household();
    const other = await t.household();
    const viewer = t.users.viewer.id;
    const mine = async () => (await t.storedNotifications()).filter((row) => row.userId === viewer);
    // The oldest of the user, so the next notification prunes them.
    for (let index = 0; index < NOTIFICATIONS_KEPT; index += 1) {
      await t.seedNotification('viewer', other, {
        createdAt: new Date(Date.UTC(2025, 0, 1, 0, index)),
      });
    }
    // Another transaction holds them, as a prune or “Mark all as read” in another household does.
    const holder = t.dataSource.createQueryRunner();
    await holder.connect();
    try {
      await holder.startTransaction();
      await holder.query('SELECT id FROM notification WHERE user_id = $1 FOR UPDATE', [viewer]);
      // A write that had to wait would fail here instead of hanging the test.
      const made = await t.dataSource.transaction(async (manager) => {
        await manager.query(`SET LOCAL lock_timeout = '2s'`);
        await lockHousehold(manager, hid);
        return service.notify(manager, hid, [draft('goalReached')]);
      });
      expect(made).toBe(3);
      expect((await mine()).length).toBeGreaterThan(NOTIFICATIONS_KEPT);
    } finally {
      await holder.rollbackTransaction();
      await holder.release();
    }
    await notify(hid, draft('goalReached'));
    expect(await mine()).toHaveLength(NOTIFICATIONS_KEPT);
  });
});
