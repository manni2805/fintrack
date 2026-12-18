import type { NotificationParams } from '@fintrack/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HouseholdInvitationsService } from '../../src/households/household-invitations.service.js';
import type { Person } from './account-support.js';
import { NotificationsTestApp } from './notification-support.js';

/**
 * `householdActivity`: the members of a shared household learn when its membership changes – a
 * member joins, leaves or is removed, a role or “Can edit” changes (ADR 0026). In the transaction
 * of the change; the user who did it is not told.
 */
describe('the notification “Household activity”', () => {
  const t = new NotificationsTestApp();
  const NAMES: Record<Person, string> = {
    admin: 'Anna Admin',
    editor: 'Emil Editor',
    viewer: 'Vera Viewer',
    stranger: 'Sven Fremd',
  };

  beforeAll(async () => {
    await t.start();
    for (const person of Object.keys(NAMES) as Person[]) {
      await t.dataSource.query('UPDATE app_user SET name = $2 WHERE id = $1', [
        t.users[person].id,
        NAMES[person],
      ]);
    }
  });
  afterAll(() => t.stop());

  /** With the keys in order, as `jsonb` stores them. */
  const canonical = (value: unknown) =>
    JSON.stringify(value, (_, inner: unknown) =>
      inner !== null && typeof inner === 'object' && !Array.isArray(inner)
        ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => a.localeCompare(b)))
        : inner,
    );
  /** In a fixed order: notifications made in the same millisecond have no order of their own. */
  const sorted = <T>(items: T[]) =>
    [...items].sort((a, b) => canonical(a).localeCompare(canonical(b)));
  /** The household activity of a household: recipient, params, target and day. */
  const told = async (householdId: string) =>
    sorted(
      (await t.storedNotifications())
        .filter((row) => row.householdId === householdId && row.kind === 'householdActivity')
        .map((row) => ({
          to: t.people([row])[0],
          params: row.params,
          target: row.target,
          aboutDate: row.aboutDate,
        })),
    );
  const about = (person: Person, params: NotificationParams) => ({
    params: { memberName: NAMES[person], ...params },
    target: { memberId: t.users[person].id },
    aboutDate: '2026-12-14',
  });
  const to = (people: Person[], person: Person, params: NotificationParams) =>
    sorted(people.map((recipient) => ({ to: recipient, ...about(person, params) })));

  const invite = async (householdId: string, canEdit = false) =>
    (
      await t.app
        .get(HouseholdInvitationsService)
        .create(householdId, t.users.admin.id, { canEdit })
    ).token;
  const accept = (person: Person, token: string) =>
    t.send(person, 'post', '/invitations/accept').send({ token });
  const update = (
    person: Person,
    householdId: string,
    member: Person,
    changes: Record<string, unknown>,
  ) =>
    t
      .send(person, 'patch', `/households/${householdId}/members/${t.users[member].id}`)
      .send(changes);

  it('tells the others that someone joined', async () => {
    const hid = await t.household();
    expect((await accept('stranger', await invite(hid))).status).toBe(200);
    expect(await told(hid)).toEqual(
      to(['admin', 'editor', 'viewer'], 'stranger', { change: 'joined' }),
    );
  });

  it('tells the remaining members that someone left', async () => {
    const hid = await t.household();
    expect((await t.send('viewer', 'post', `/households/${hid}/leave`)).status).toBe(204);
    expect(await told(hid)).toEqual(to(['admin', 'editor'], 'viewer', { change: 'left' }));
  });

  it('tells the remaining members that someone was removed, but not the admin who did it', async () => {
    const hid = await t.household();
    const response = await t.send(
      'admin',
      'delete',
      `/households/${hid}/members/${t.users.viewer.id}`,
    );
    expect(response.status).toBe(204);
    expect(await told(hid)).toEqual(to(['editor'], 'viewer', { change: 'removed' }));
  });

  it('tells the others and the member themselves of a new role', async () => {
    const hid = await t.household();
    expect((await update('admin', hid, 'editor', { role: 'admin' })).status).toBe(200);
    expect(await told(hid)).toEqual(
      to(['editor', 'viewer'], 'editor', { change: 'role', role: 'admin' }),
    );
  });

  it('tells the others and the member themselves that “Can edit” changed', async () => {
    const hid = await t.household();
    expect((await update('admin', hid, 'viewer', { canEdit: true })).status).toBe(200);
    expect(await told(hid)).toEqual(
      to(['editor', 'viewer'], 'viewer', { change: 'canEdit', canEdit: true }),
    );
  });

  it('tells both when one request changes role and “Can edit”', async () => {
    const hid = await t.household();
    const response = await update('admin', hid, 'viewer', { role: 'admin', canEdit: true });
    expect(response.status).toBe(200);
    expect(await told(hid)).toEqual(
      sorted([
        ...to(['editor', 'viewer'], 'viewer', { change: 'role', role: 'admin' }),
        ...to(['editor', 'viewer'], 'viewer', { change: 'canEdit', canEdit: true }),
      ]),
    );
  });

  it('does not tell the admin who changed their own permission', async () => {
    const hid = await t.household();
    expect((await update('admin', hid, 'admin', { canEdit: true })).status).toBe(200);
    expect(await told(hid)).toEqual(
      to(['editor', 'viewer'], 'admin', { change: 'canEdit', canEdit: true }),
    );
  });

  it('tells two changes of one member on one day', async () => {
    const hid = await t.household();
    expect((await accept('stranger', await invite(hid))).status).toBe(200);
    expect((await update('admin', hid, 'stranger', { role: 'admin' })).status).toBe(200);
    expect(await told(hid)).toEqual(
      sorted([
        ...to(['admin', 'editor', 'viewer'], 'stranger', { change: 'joined' }),
        ...to(['editor', 'viewer', 'stranger'], 'stranger', { change: 'role', role: 'admin' }),
      ]),
    );
  });

  it('tells a retried request once', async () => {
    const hid = await t.household();
    const token = await invite(hid);
    expect((await accept('stranger', token)).status).toBe(200);
    expect((await accept('stranger', token)).status).not.toBe(200);
    expect((await update('admin', hid, 'viewer', { canEdit: true })).status).toBe(200);
    expect((await update('admin', hid, 'viewer', { canEdit: true })).status).toBe(200);
    expect((await update('admin', hid, 'viewer', {})).status).toBe(200);
    expect(await told(hid)).toEqual(
      sorted([
        ...to(['admin', 'editor', 'viewer'], 'stranger', { change: 'joined' }),
        ...to(['editor', 'viewer', 'stranger'], 'viewer', { change: 'canEdit', canEdit: true }),
      ]),
    );
  });

  it('is not made for a refused change', async () => {
    const hid = await t.household();
    expect((await update('editor', hid, 'viewer', { canEdit: true })).status).toBe(403);
    expect((await update('admin', hid, 'admin', { role: 'member' })).status).toBe(409);
    expect(await told(hid)).toEqual([]);
  });

  it('is not made where nobody else is a member', async () => {
    const hid = await t.household();
    await t.send('admin', 'delete', `/households/${hid}/members/${t.users.viewer.id}`);
    await t.send('admin', 'delete', `/households/${hid}/members/${t.users.editor.id}`);
    const before = await told(hid);
    expect((await update('admin', hid, 'admin', { canEdit: true })).status).toBe(200);
    expect(await told(hid)).toEqual(before);
    expect((await t.send('admin', 'post', `/households/${hid}/leave`)).status).toBe(204);
    expect(await told(hid)).toEqual([]);
  });

  it('is not made for a member who switched it off', async () => {
    const hid = await t.household();
    await t.setNotifications('viewer', { householdActivity: false });
    try {
      expect((await update('admin', hid, 'viewer', { canEdit: true })).status).toBe(200);
      expect(await told(hid)).toEqual(
        to(['editor'], 'viewer', { change: 'canEdit', canEdit: true }),
      );
    } finally {
      await t.setNotifications('viewer', {});
    }
  });

  it('is listed to every member, whatever the household shares', async () => {
    const hid = await t.household({ goals: false, rates: false, balances: false });
    expect((await update('admin', hid, 'editor', { role: 'admin' })).status).toBe(200);
    const response = await t.send('viewer', 'get', '/notifications');
    expect(response.status).toBe(200);
    expect(response.body.items).toContainEqual(
      expect.objectContaining({
        householdId: hid,
        kind: 'householdActivity',
        params: { memberName: NAMES.editor, change: 'role', role: 'admin' },
        target: { memberId: t.users.editor.id },
      }),
    );
  });
});
