import { type BookingCreateRequest, ErrorCode } from '@fintrack/shared';
import type { Response } from 'supertest';
import type { QueryRunner } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/common/uuid.js';
import type { Person } from './account-support.js';
import { BookingsTestApp } from './booking-support.js';
import { householdLock, whileLocked } from './locks.js';
import { seedAccount, seedBooking, seedGoal } from './support.js';

/**
 * Requests that arrive together (ADR 0011): a second connection holds the lock of the household, the
 * requests wait for it, something may change meanwhile, and then all of them go on one by one. The
 * rules of the saved amount hold for the sum of them.
 */
describe('bookings under the household lock', () => {
  const t = new BookingsTestApp();
  let hid: string;
  let account: string;
  let goal: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    account = await seedAccount(t.app, hid);
    goal = await seedGoal(t.app, hid, account);
  });

  const body = (values: Partial<BookingCreateRequest> = {}): BookingCreateRequest => ({
    id: uuidv7(t.clock.now()),
    goalId: goal,
    type: 'in',
    amountCents: 1_000,
    bookingDate: '2026-12-14',
    ...values,
  });
  const create = (person: Person, values: object) => () =>
    t.send(person, 'post', `/households/${hid}/bookings`).send(values);
  const statuses = (responses: Response[]) => responses.map(({ status }) => status).sort();
  const saved = async (goalId = goal) =>
    ((await t.send('admin', 'get', `/goals/${goalId}`)).body as { savedCents: number }).savedCents;

  /** What can change while a write of the editor waits, and what the write answers then. */
  const CHANGES: [string, (runner: QueryRunner) => Promise<unknown>, number][] = [
    [
      'was removed',
      (runner) =>
        runner.query('DELETE FROM household_member WHERE household_id = $1 AND user_id = $2', [
          hid,
          t.users.editor.id,
        ]),
      404,
    ],
    [
      'may no longer edit',
      (runner) =>
        runner.query(
          'UPDATE household_member SET can_edit = false WHERE household_id = $1 AND user_id = $2',
          [hid, t.users.editor.id],
        ),
      403,
    ],
    [
      'can no longer see the goals',
      (runner) => runner.query('UPDATE household SET share_goals = false WHERE id = $1', [hid]),
      404,
    ],
  ];

  describe('POST /api/households/:hid/bookings', () => {
    it('lets only one of two withdrawals take what is saved', async () => {
      await seedBooking(t.app, hid, goal, { amountCents: 1_500 });
      const responses = await whileLocked(t.dataSource, householdLock(hid), [
        create('editor', body({ type: 'out' })),
        create('admin', body({ type: 'out' })),
      ]);
      expect(statuses(responses)).toEqual([201, 400]);
      expect(responses.find(({ status }) => status === 400)!.body).toMatchObject({
        errors: { amountCents: { code: 'WITHDRAWAL_EXCEEDS_SAVED', params: { maxCents: 500 } } },
      });
      expect(await saved()).toBe(500);
    });

    it('completes a cycle once for two payouts', async () => {
      const repeating = await seedGoal(t.app, hid, account, { repeatRule: { type: 'monthly' } });
      await seedBooking(t.app, hid, repeating, { amountCents: 1_000 });
      const responses = await whileLocked(t.dataSource, householdLock(hid), [
        create('editor', body({ goalId: repeating, type: 'out' })),
        create('admin', body({ goalId: repeating, type: 'out' })),
      ]);
      expect(statuses(responses)).toEqual([201, 400]);
      expect(responses.find(({ status }) => status === 201)!.body).toMatchObject({
        events: [{ type: 'cycleRestarted', goalId: repeating, cycleNo: 2 }],
      });
      // The second one meets the new cycle, which has nothing yet.
      expect(responses.find(({ status }) => status === 400)!.body).toMatchObject({
        errors: { amountCents: { code: 'WITHDRAWAL_EXCEEDS_SAVED', params: { maxCents: 0 } } },
      });
      expect(await t.storedCycles(hid)).toHaveLength(1);
    });

    it('creates one booking for two identical requests', async () => {
      const sent = body();
      const responses = await whileLocked(t.dataSource, householdLock(hid), [
        create('editor', sent),
        create('editor', sent),
      ]);
      expect(statuses(responses)).toEqual([200, 201]);
      expect(await t.storedBookings(hid)).toHaveLength(1);
      expect(await saved()).toBe(1_000);
    });

    it('creates nothing if the goal was deleted while the request waited', async () => {
      const [response] = await whileLocked(
        t.dataSource,
        householdLock(hid),
        [create('editor', body())],
        (runner) => runner.query('DELETE FROM goal WHERE id = $1', [goal]),
      );
      expect(response!.status).toBe(400);
      expect(response!.body).toMatchObject({ errors: { goalId: { code: 'GOAL_UNKNOWN' } } });
      expect(await t.storedBookings(hid)).toEqual([]);
    });

    it.each(CHANGES)(
      'creates nothing if the member %s while the request waited',
      async (_, change, status) => {
        const [response] = await whileLocked(
          t.dataSource,
          householdLock(hid),
          [create('editor', body())],
          change,
        );
        expect(response!.status).toBe(status);
        expect(await t.storedBookings(hid)).toEqual([]);
      },
    );

    it('gives an id to the household that stored it first', async () => {
      const other = await t.household();
      const otherGoal = await seedGoal(t.app, other, await seedAccount(t.app, other));
      const sent = body();
      const [response] = await whileLocked(
        t.dataSource,
        [
          `INSERT INTO booking (id, household_id, goal_id, cycle_no, type, amount_cents, booking_date, created_at)
           VALUES ($1, $2, $3, 1, 'in', 1, '2026-12-14', now())`,
          [sent.id, other, otherGoal],
        ],
        [create('editor', sent)],
      );
      expect(response!.status).toBe(409);
      expect(response!.body).toMatchObject({ code: ErrorCode.ID_CONFLICT });
      expect(await t.storedBookings(hid)).toEqual([]);
    });
  });

  describe('PATCH /api/bookings/:id', () => {
    const update = (person: Person, id: string, values: object) => () =>
      t.send(person, 'patch', `/bookings/${id}`).send(values);

    it('lets only one of two edits take what is saved', async () => {
      await seedBooking(t.app, hid, goal, { amountCents: 1_000 });
      const first = await seedBooking(t.app, hid, goal, { type: 'out', amountCents: 100 });
      const second = await seedBooking(t.app, hid, goal, { type: 'out', amountCents: 100 });
      const responses = await whileLocked(t.dataSource, householdLock(hid), [
        update('editor', first, { amountCents: 600 }),
        update('admin', second, { amountCents: 600 }),
      ]);
      expect(statuses(responses)).toEqual([200, 400]);
      expect(await saved()).toBe(300);
    });

    it('moves nothing if the other goal was deleted while the request waited', async () => {
      const id = await seedBooking(t.app, hid, goal);
      const other = await seedGoal(t.app, hid, account);
      const [response] = await whileLocked(
        t.dataSource,
        householdLock(hid),
        [update('editor', id, { goalId: other })],
        (runner) => runner.query('DELETE FROM goal WHERE id = $1', [other]),
      );
      expect(response!.status).toBe(400);
      expect(response!.body).toMatchObject({ errors: { goalId: { code: 'GOAL_UNKNOWN' } } });
      expect((await t.storedBookings(hid))[0]).toMatchObject({ goalId: goal, editedAt: null });
    });

    it('changes nothing if the booking was deleted while the request waited', async () => {
      const id = await seedBooking(t.app, hid, goal);
      const [response] = await whileLocked(
        t.dataSource,
        householdLock(hid),
        [update('editor', id, { amountCents: 5 })],
        (runner) => runner.query('UPDATE booking SET deleted_at = now() WHERE id = $1', [id]),
      );
      expect(response!.status).toBe(404);
      expect((await t.storedBookings(hid))[0]).toMatchObject({ amountCents: 10_000 });
    });

    it.each(CHANGES)(
      'changes nothing if the member %s while the request waited',
      async (_, change, status) => {
        const id = await seedBooking(t.app, hid, goal);
        const [response] = await whileLocked(
          t.dataSource,
          householdLock(hid),
          [update('editor', id, { amountCents: 5 })],
          change,
        );
        expect(response!.status).toBe(status);
        expect((await t.storedBookings(hid))[0]).toMatchObject({ amountCents: 10_000 });
      },
    );
  });

  describe('DELETE /api/bookings/:id', () => {
    const remove = (person: Person, id: string) => () =>
      t.send(person, 'delete', `/bookings/${id}`);

    it('does not let a delete and a withdrawal together take more than is saved', async () => {
      const deposit = await seedBooking(t.app, hid, goal, { amountCents: 1_000 });
      await seedBooking(t.app, hid, goal, { amountCents: 500 });
      const responses = await whileLocked(t.dataSource, householdLock(hid), [
        create('editor', body({ type: 'out', amountCents: 1_000 })),
        remove('admin', deposit),
      ]);
      // Whichever comes second finds the money gone: 400 for the withdrawal, 409 for the delete.
      const [withdrawal, deleted] = responses.map(({ status }) => status);
      expect([
        [201, 409],
        [400, 200],
      ]).toContainEqual([withdrawal, deleted]);
      expect(await saved()).toBe(500);
    });

    it.each(CHANGES)(
      'deletes nothing if the member %s while the request waited',
      async (_, change, status) => {
        const id = await seedBooking(t.app, hid, goal);
        const [response] = await whileLocked(
          t.dataSource,
          householdLock(hid),
          [remove('editor', id)],
          change,
        );
        expect(response!.status).toBe(status);
        expect((await t.storedBookings(hid))[0]).toMatchObject({ deletedAt: null });
      },
    );
  });

  describe('POST /api/bookings/:id/restore', () => {
    const restore = (person: Person, id: string) => () =>
      t.send(person, 'post', `/bookings/${id}/restore`);

    it('restores once for two requests', async () => {
      const id = await seedBooking(t.app, hid, goal, { deletedAt: t.clock.now() });
      const responses = await whileLocked(t.dataSource, householdLock(hid), [
        restore('editor', id),
        restore('admin', id),
      ]);
      expect(statuses(responses)).toEqual([200, 200]);
      expect(await saved()).toBe(10_000);
    });

    it.each(CHANGES)(
      'restores nothing if the member %s while the request waited',
      async (_, change, status) => {
        const id = await seedBooking(t.app, hid, goal, { deletedAt: t.clock.now() });
        const [response] = await whileLocked(
          t.dataSource,
          householdLock(hid),
          [restore('editor', id)],
          change,
        );
        expect(response!.status).toBe(status);
        expect((await t.storedBookings(hid))[0]!.deletedAt).not.toBeNull();
      },
    );
  });
});
