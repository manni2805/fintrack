import type { BookingCreateRequest, RateCreateRequest } from '@fintrack/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import type { Person } from './account-support.js';
import { NotificationsTestApp } from './notification-support.js';
import { seedAccount, seedBooking, seedGoal } from './support.js';

/**
 * `goalReached` when a write of a user reaches a goal: in the transaction of the booking, for the
 * other members who may see the goals (ADR 0026). The user who did it sees B08 instead.
 */
describe('the notification “Goal reached” of a write', () => {
  const t = new NotificationsTestApp();
  let hid: string;
  let goal: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    goal = await seedGoal(t.app, hid, await seedAccount(t.app, hid), {
      name: 'Urlaub',
      targetCents: 50_000,
    });
  });

  const booking = (values: Partial<BookingCreateRequest> = {}): BookingCreateRequest => ({
    id: uuidv7(t.clock.now()),
    goalId: goal,
    type: 'in',
    amountCents: 10_000,
    bookingDate: '2026-12-14',
    ...values,
  });
  const book = (person: Person, values: Partial<BookingCreateRequest> = {}) =>
    t.send(person, 'post', `/households/${hid}/bookings`).send(booking(values));
  const reached = async (householdId = hid) =>
    (await t.storedNotifications()).filter(
      (row) => row.householdId === householdId && row.kind === 'goalReached',
    );

  it('goes to the others when a deposit reaches the goal', async () => {
    expect((await book('editor', { amountCents: 40_000 })).status).toBe(201);
    expect(await reached()).toEqual([]);
    const response = await book('editor', { amountCents: 10_000 });
    expect(response.body.events).toEqual([{ type: 'goalReached', goalId: goal, cycleNo: 1 }]);
    const rows = await reached();
    expect(t.people(rows)).toEqual(['admin', 'viewer']);
    expect(rows[0]).toMatchObject({
      subjectId: goal,
      // Today in Berlin.
      aboutDate: '2026-12-14',
      params: { goalName: 'Urlaub', amountCents: 50_000 },
      target: { goalId: goal },
      readAt: null,
    });
  });

  it('goes to the others when an edit reaches the goal', async () => {
    const id = await seedBooking(t.app, hid, goal, { amountCents: 20_000 });
    const response = await t
      .send('admin', 'patch', `/bookings/${id}`)
      .send({ amountCents: 60_000 });
    expect(response.status).toBe(200);
    expect(t.people(await reached())).toEqual(['editor', 'viewer']);
  });

  it('goes to the others when a new savings rate books a deposit that reaches the goal', async () => {
    const rate: RateCreateRequest = {
      id: uuidv7(t.clock.now()),
      amountCents: 50_000,
      rhythm: { type: 'monthly' },
      startDate: '2026-12-14',
    };
    const response = await t.send('editor', 'post', `/goals/${goal}/rates`).send(rate);
    expect(response.status).toBe(201);
    expect(t.people(await reached())).toEqual(['admin', 'viewer']);
  });

  it('goes only to admins while the goals are not shared, and not to the one who did it', async () => {
    const hidden = await t.household({ goals: false });
    const hiddenGoal = await seedGoal(t.app, hidden, await seedAccount(t.app, hidden), {
      targetCents: 100,
    });
    const response = await t
      .send('admin', 'post', `/households/${hidden}/bookings`)
      .send(booking({ goalId: hiddenGoal, amountCents: 100 }));
    expect(response.status).toBe(201);
    expect(await reached(hidden)).toEqual([]);
  });

  it('is not made when the write is refused', async () => {
    const response = await book('viewer', { amountCents: 50_000 });
    expect(response.status).toBe(403);
    expect(await reached()).toEqual([]);
  });

  it('is made once a day for a goal, also when it is reached again', async () => {
    const first = await book('editor', { amountCents: 50_000 });
    await t
      .send('editor', 'post', `/households/${hid}/bookings`)
      .send(booking({ type: 'out', amountCents: 1_000 }));
    await book('editor', { amountCents: 1_000 });
    expect(first.status).toBe(201);
    expect((await reached()).map(({ userId }) => userId).sort()).toEqual(
      [t.users.admin.id, t.users.viewer.id].sort(),
    );
  });
});
