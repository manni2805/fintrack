import { HOME_SECTIONS, type OverviewResponse } from '@fintrack/shared';
import type { QueryRunner } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BookingsTestApp } from './booking-support.js';
import { type RowLock, whileLocked } from './locks.js';
import { seedAccount, seedBooking, seedGoal, seedRate } from './support.js';

/** Stops every reader of the bookings, so the overview waits after it has read the accounts. */
const BOOKINGS_LOCK: RowLock = ['LOCK TABLE booking IN ACCESS EXCLUSIVE MODE', []];

describe('how the overview reads the database', () => {
  const t = new BookingsTestApp();
  let hid: string;
  let account: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    account = await seedAccount(t.app, hid, { balanceCents: 10_000 });
    const home = Object.fromEntries(HOME_SECTIONS.map((section) => [section, true]));
    await t.dataSource.query('UPDATE user_preferences SET page_views = $2 WHERE user_id = $1', [
      t.users.viewer.id,
      { [hid]: { home } },
    ]);
  });

  const read = async (): Promise<OverviewResponse> => {
    const response = await t.send('viewer', 'get', `/households/${hid}/overview`);
    expect(response.status).toBe(200);
    return response.body as OverviewResponse;
  };

  it('shows one moment, and a write in between neither waits nor shows in a part of it', async () => {
    const goal = await seedGoal(t.app, hid, account, { name: 'Urlaub', dueDate: '2027-07-01' });
    await seedBooking(t.app, hid, goal, { amountCents: 10_000 });
    await seedRate(t.app, hid, goal, { amountCents: 100 });
    const before = await read();

    const [during] = await whileLocked(t.dataSource, BOOKINGS_LOCK, [read], async (writer) => {
      // The overview is open in the middle: a writer that had to wait for it would never finish.
      await writer.query(`SET LOCAL lock_timeout = '5s'`);
      await writer.query('UPDATE account SET balance_cents = 15000 WHERE id = $1', [account]);
      await writer.query(`UPDATE goal SET name = 'Reise' WHERE id = $1`, [goal]);
      await writer.query('UPDATE booking SET amount_cents = 15000 WHERE goal_id = $1', [goal]);
      await writer.query('UPDATE rate SET amount_cents = 200 WHERE goal_id = $1', [goal]);
    });
    expect(during).toEqual(before);

    expect(await read()).toMatchObject({
      balance: { totalCents: 15_000 },
      saved: { totalCents: 15_000 },
      paidIn: { totalCents: 15_000 },
      goalsDue: [{ name: 'Reise', savedCents: 15_000 }],
      recentBookings: [{ goalName: 'Reise', amountCents: 15_000 }],
      ratesPerMonth: { totalCents: 200, goals: [{ goalName: 'Reise' }] },
    });
    const { depositsPerMonth, savedOverTime } = await read();
    expect(depositsPerMonth?.at(-1)?.depositCents).toBe(15_000);
    expect(savedOverTime?.at(-1)?.totalCents).toBe(15_000);
  });

  it('takes as many queries for ten accounts and goals as for one', async () => {
    const runner = t.dataSource.createQueryRunner();
    const query = vi.spyOn(Object.getPrototypeOf(runner) as QueryRunner, 'query');
    const add = async (number: number) => {
      const goal = await seedGoal(t.app, hid, await seedAccount(t.app, hid), {
        dueDate: `2027-01-${10 + number}`,
      });
      await seedRate(t.app, hid, goal);
      await seedBooking(t.app, hid, goal);
    };
    const queries = async () => {
      query.mockClear();
      await read();
      return query.mock.calls.length;
    };
    try {
      await add(0);
      const one = await queries();
      for (let number = 1; number < 10; number++) await add(number);
      expect(await queries()).toBe(one);
    } finally {
      query.mockRestore();
      await runner.release();
    }
  });
});
