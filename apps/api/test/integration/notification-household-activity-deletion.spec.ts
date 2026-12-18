import type { NotificationParams } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AccountRemoval } from '../../src/account/account-removal.service.js';
import { uuidv7 } from '../../src/common/uuid.js';
import { Notification } from '../../src/notifications/notification.entity.js';
import {
  type SeededUser,
  TestClock,
  createTestApp,
  createTestDatabase,
  seedHousehold,
  seedUser,
  testConfig,
} from './support.js';

/**
 * The household activity when an account is deleted (ADR 0026): no notification keeps the name of
 * the deleted user; what was told about them stays, as about a “Deleted user”.
 */
describe('the household activity of a deleted account', () => {
  const clock = new TestClock(new Date('2026-12-14T09:00:00.000Z'));
  let app: NestExpressApplication;
  let dataSource: DataSource;
  let user: SeededUser;
  let other: SeededUser;
  let third: SeededUser;
  let counter = 0;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    dataSource = app.get(DataSource);
  });

  beforeEach(async () => {
    counter += 1;
    const seed = (who: string) =>
      seedUser(app, { email: `${who}-${counter}@example.org`, name: `Name ${who}-${counter}` });
    [user, other, third] = [await seed('goes'), await seed('other'), await seed('third')];
  });

  afterAll(async () => {
    await app.close();
  });

  const remove = (who: SeededUser) =>
    app.get(AccountRemoval).remove(who.id, '203.0.113.7', () => Promise.resolve(null));

  /** A household activity notification of `to` about `member`, written directly. */
  const seedActivity = async (to: SeededUser, householdId: string, member: SeededUser) => {
    const id = uuidv7(clock.now());
    await dataSource.getRepository(Notification).insert({
      id,
      userId: to.id,
      householdId,
      kind: 'householdActivity',
      subjectId: uuidv7(clock.now()),
      aboutDate: '2026-12-14',
      params: { change: 'joined', memberName: 'Name' },
      target: { memberId: member.id },
      createdAt: clock.now(),
      readAt: null,
    });
    return id;
  };

  const stored = async (id: string) =>
    dataSource.getRepository(Notification).findOneByOrFail({ id });

  /** With the keys in order, as `jsonb` stores them. */
  const canonical = (value: unknown) =>
    JSON.stringify(value, (_, inner: unknown) =>
      inner !== null && typeof inner === 'object' && !Array.isArray(inner)
        ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => a.localeCompare(b)))
        : inner,
    );
  /** The household activity of a household as `[recipient, params, target]`, in a fixed order. */
  const told = async (householdId: string) =>
    (
      await dataSource
        .getRepository(Notification)
        .findBy({ householdId, kind: 'householdActivity' })
    )
      .map((row) => [row.userId, row.params, row.target] as const)
      .sort((a, b) => canonical(a).localeCompare(canonical(b)));
  const sortedLike = (rows: (readonly [string, NotificationParams, object])[]) =>
    [...rows].sort((a, b) => canonical(a).localeCompare(canonical(b)));

  it('tells the others that a member left, without a name', async () => {
    const shared = await seedHousehold(app, {
      members: [{ userId: other.id, role: 'admin' }, { userId: user.id }, { userId: third.id }],
    });
    await remove(user);
    expect(await told(shared)).toEqual(
      sortedLike([
        [other.id, { change: 'left' }, {}],
        [third.id, { change: 'left' }, {}],
      ]),
    );
  });

  it('tells the others and the new admin that the admin role passed on', async () => {
    const shared = await seedHousehold(app, {
      members: [{ userId: user.id, role: 'admin' }, { userId: other.id }, { userId: third.id }],
    });
    await remove(user);
    const promoted = {
      change: 'role',
      role: 'admin',
      memberName: `Name other-${counter}`,
    } satisfies NotificationParams;
    expect(await told(shared)).toEqual(
      sortedLike([
        [other.id, promoted, { memberId: other.id }],
        [third.id, promoted, { memberId: other.id }],
        [other.id, { change: 'left' }, {}],
        [third.id, { change: 'left' }, {}],
      ]),
    );
  });

  it('tells nothing when nobody else is a member', async () => {
    const alone = await seedHousehold(app, { members: [{ userId: user.id, role: 'admin' }] });
    await remove(user);
    expect(
      await dataSource.query('SELECT 1 FROM notification WHERE household_id = ANY($1::uuid[])', [
        [alone, user.householdId],
      ]),
    ).toEqual([]);
  });

  it('takes the name out of what was told about them, in every household', async () => {
    const shared = await seedHousehold(app, {
      members: [{ userId: other.id, role: 'admin' }, { userId: user.id }, { userId: third.id }],
    });
    // A household the user left before: what was told there named them too.
    const left = await seedHousehold(app, {
      members: [{ userId: other.id, role: 'admin' }, { userId: third.id }],
    });
    const aboutUser = [
      await seedActivity(other, shared, user),
      await seedActivity(third, left, user),
    ];
    const aboutThird = await seedActivity(other, shared, third);

    await remove(user);

    for (const id of aboutUser) {
      const { params, target } = await stored(id);
      expect({ params, target }).toEqual({
        params: { change: 'joined' } satisfies NotificationParams,
        target: {},
      });
    }
    const { params, target } = await stored(aboutThird);
    expect({ params, target }).toEqual({
      params: { change: 'joined', memberName: 'Name' },
      target: { memberId: third.id },
    });
  });
});
