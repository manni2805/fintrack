import { ADMIN_LOG_GROUPS, ErrorCode } from '@fintrack/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LOGGED_ACTIONS } from '../../src/admin/log/logged-actions.js';
import { AUDIT_ACTIONS } from '../../src/audit/audit.service.js';
import { LOG_PATH, idsOf, readLog, seedEvent } from './admin-log-support.js';
import { AdminTestApp } from './admin-support.js';
import type { SeededUser } from './support.js';

describe('the filters of the log', () => {
  const t = new AdminTestApp();
  let person: SeededUser;
  let other: SeededUser;

  beforeAll(async () => {
    await t.start();
    person = await t.newUser();
    other = await t.newUser('other');
  });
  afterAll(() => t.app.close());
  beforeEach(() => t.dataSource.query('DELETE FROM audit_event'));

  /** Every action FinTrack records, by `actor` about `target`, with what each condition asks for. */
  const seedEverything = async (actor: string, target: string) => {
    for (const action of AUDIT_ACTIONS) {
      await seedEvent(t, {
        action,
        actor,
        householdId: person.householdId,
        target: ['app_user', target],
        meta: { origin: 'admin', reason: 'wrong_code' },
      });
    }
  };
  const actionsOf = async (query: Record<string, string>) =>
    (await readLog(t, query)).items.map(({ action }) => action).sort();
  const listed = (group?: string) =>
    Object.entries(LOGGED_ACTIONS)
      .filter(([, entry]) => group === undefined || entry.group === group)
      .map(([action]) => action)
      .sort();

  it.each(ADMIN_LOG_GROUPS)('group %s has only its own events', async (group) => {
    await seedEverything(t.admin.id, person.id);
    expect(await actionsOf({ group })).toEqual(listed(group));
  });

  it.each(ADMIN_LOG_GROUPS)('group %s keeps the conditions', async (group) => {
    const meta = { origin: 'self', reason: 'wrong_password' };
    await seedEvent(t, { action: 'auth.mfa.failed', meta });
    await seedEvent(t, { action: 'auth.password.resetLinkCreated', meta });
    await seedEvent(t, { action: 'auth.session.ended', target: ['user_session', randomUUID()] });
    expect(await actionsOf({ group })).toEqual([]);
  });

  it('a person is found as the actor and as the target, and nobody else', async () => {
    const byPerson = await seedEvent(t, { action: 'auth.signIn.succeeded', actor: person.id });
    const aboutPerson = await seedEvent(t, {
      action: 'admin.user.activated',
      actor: t.admin.id,
      target: ['app_user', person.id],
    });
    await seedEvent(t, { action: 'auth.signIn.succeeded', actor: other.id });
    await seedEvent(t, { action: 'auth.signIn.failed' });
    // An id of something else is no person, even if it were the same.
    await seedEvent(t, { action: 'invitation.app.created', target: ['app_invitation', person.id] });
    expect(idsOf(await readLog(t, { userId: person.id })).sort()).toEqual(
      [byPerson, aboutPerson].sort(),
    );
    expect(idsOf(await readLog(t, { userId: person.id.toUpperCase() }))).toHaveLength(2);
  });

  it('a person brings no event of a household with them', async () => {
    await seedEverything(person.id, person.id);
    expect(await actionsOf({ userId: person.id })).toEqual(listed());
  });

  it('both together have what fits both', async () => {
    await seedEverything(t.admin.id, person.id);
    await seedEverything(other.id, other.id);
    const { items } = await readLog(t, { group: 'failed', userId: person.id });
    expect(items.map(({ action }) => action).sort()).toEqual(listed('failed'));
    for (const { subject } of items) expect(subject?.id).toBe(person.id);
  });

  it('hold on every page', async () => {
    for (let n = 0; n < 35; n++) {
      const at = new Date(t.clock.now().getTime() - n * 1000);
      await seedEvent(t, { action: 'auth.signIn.succeeded', actor: person.id, at });
      await seedEvent(t, { action: 'auth.signIn.succeeded', actor: other.id, at });
      await seedEvent(t, { action: 'auth.signIn.failed', target: ['app_user', person.id], at });
    }
    const query = { group: 'signIn', userId: person.id };
    const first = await readLog(t, query);
    const second = await readLog(t, { ...query, cursor: first.nextCursor! });
    expect([first.items.length, second.items.length, second.nextCursor]).toEqual([30, 5, null]);
    for (const { action, subject } of [...first.items, ...second.items]) {
      expect([action, subject?.id]).toEqual(['auth.signIn.succeeded', person.id]);
    }
  });

  it('a person that does not exist has an empty list', async () => {
    await seedEverything(t.admin.id, person.id);
    expect(await readLog(t, { userId: randomUUID() })).toEqual({ items: [], nextCursor: null });
  });

  it.each([
    ['an unknown group', 'group=households', 'group', 'IS_IN'],
    ['an empty group', 'group=', 'group', 'IS_IN'],
    ['two groups', 'group=signIn&group=failed', 'group', 'IS_IN'],
    ['what is no UUID', 'userId=1', 'userId', 'IS_UUID'],
    ['an empty person', 'userId=', 'userId', 'IS_UUID'],
  ])('refuse %s', async (_, query, field, code) => {
    const response = await t.call({ method: 'get', path: `${LOG_PATH}?${query}` });
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      code: ErrorCode.VALIDATION_FAILED,
      errors: { [field]: { code } },
    });
  });
});
