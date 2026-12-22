import { randomUUID } from 'node:crypto';
import { ErrorCode, type RateInfo } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Person } from './account-support.js';
import { RatesTestApp } from './rate-support.js';
import { seedAccount, seedBooking, seedGoal, seedRate } from './support.js';
import { inTimeZone } from './time-zone.js';

describe('GET /api/goals/:id/rates (S03)', () => {
  inTimeZone('Pacific/Apia');
  const t = new RatesTestApp();
  let hid: string;
  let goal: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    goal = await seedGoal(t.app, hid, await seedAccount(t.app, hid));
  });

  const list = (person: Person, goalId = goal) => t.send(person, 'get', `/goals/${goalId}/rates`);
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 14, 8, minute));

  it('answers a rate with what it booked and its next date', async () => {
    const id = await seedRate(t.app, hid, goal, {
      amountCents: 4_500,
      rhythm: { type: 'custom', every: 2, unit: 'week' },
      startDate: '2026-11-02',
      endRule: { type: 'count', count: 12 },
      executedCount: 3,
      lastRunOn: '2026-11-30',
      createdAt: at(1),
    });
    const booked = { source: 'rate', rateId: id } as const;
    await seedBooking(t.app, hid, goal, {
      ...booked,
      amountCents: 4_500,
      bookingDate: '2026-11-02',
    });
    // An edited amount counts as it is now, a deleted booking not at all.
    await seedBooking(t.app, hid, goal, {
      ...booked,
      amountCents: 5_000,
      bookingDate: '2026-11-16',
    });
    await seedBooking(t.app, hid, goal, {
      ...booked,
      bookingDate: '2026-11-30',
      deletedAt: t.clock.now(),
    });
    // A booking by hand and one moved to another goal: only the second is of the rate.
    await seedBooking(t.app, hid, goal, { amountCents: 70_000 });
    const other = await seedGoal(t.app, hid, await seedAccount(t.app, hid), { cycleNo: 3 });
    await seedBooking(t.app, hid, other, {
      ...booked,
      amountCents: 100,
      bookingDate: '2026-12-01',
    });

    const response = await list('viewer');
    expect(response.status).toBe(200);
    expect(response.body).toEqual([
      {
        id,
        goalId: goal,
        amountCents: 4_500,
        rhythm: { type: 'custom', every: 2, unit: 'week' },
        startDate: '2026-11-02',
        endRule: { type: 'count', count: 12 },
        status: 'active',
        endedAt: null,
        executedCount: 3,
        lastRunOn: '2026-11-30',
        bookedCents: 9_600,
        nextDate: '2026-12-14',
        createdAt: at(1).toISOString(),
      } satisfies RateInfo,
    ]);
  });

  it('lists the active rates first, then the ended ones, each by when they were made', async () => {
    const ended = { status: 'ended', endedAt: '2026-12-01' } as const;
    const ids = [
      await seedRate(t.app, hid, goal, { ...ended, createdAt: at(1) }),
      await seedRate(t.app, hid, goal, { createdAt: at(4) }),
      await seedRate(t.app, hid, goal, { ...ended, createdAt: at(0) }),
      await seedRate(t.app, hid, goal, { createdAt: at(2) }),
    ];
    await seedRate(t.app, hid, await seedGoal(t.app, hid, await seedAccount(t.app, hid)));
    const body = (await list('admin')).body as RateInfo[];
    expect(body.map((rate) => rate.id)).toEqual([ids[3], ids[1], ids[2], ids[0]]);
    expect(body.map((rate) => [rate.status, rate.endedAt, rate.nextDate])).toEqual([
      ['active', null, '2026-12-14'],
      ['active', null, '2026-12-14'],
      ['ended', '2026-12-01', null],
      ['ended', '2026-12-01', null],
    ]);
  });

  it('answers no last run before the first deposit, and keeps it once the rate ended', async () => {
    await seedRate(t.app, hid, goal, { startDate: '2026-12-20', createdAt: at(1) });
    const ended = { status: 'ended', endedAt: '2026-12-01', lastRunOn: '2026-11-28' } as const;
    await seedRate(t.app, hid, goal, { ...ended, createdAt: at(2) });
    const body = (await list('viewer')).body as RateInfo[];
    expect(body.map(({ lastRunOn }) => lastRunOn)).toEqual([null, '2026-11-28']);
  });

  it('answers an empty list for a goal without rates', async () => {
    expect((await list('viewer')).body).toEqual([]);
  });

  it('answers 404 for another household, a missing and a malformed goal', async () => {
    await seedRate(t.app, hid, goal);
    for (const [person, goalId] of [
      ['stranger', goal],
      ['admin', randomUUID()],
      ['admin', 'not-a-uuid'],
    ] as const) {
      const response = await list(person, goalId);
      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
    }
  });

  it.each<[Person, { goals?: boolean; rates?: boolean }, number]>([
    ['admin', { rates: false }, 200],
    ['admin', { goals: false, rates: false }, 200],
    ['viewer', { rates: false }, 404],
    ['viewer', { goals: false }, 404],
    ['editor', { rates: false }, 404],
    ['viewer', {}, 200],
  ])('answers %s with the sharing %j: %i', async (person, sharing, status) => {
    const household = await t.household(sharing);
    const goalId = await seedGoal(t.app, household, await seedAccount(t.app, household));
    await seedRate(t.app, household, goalId);
    const response = await list(person, goalId);
    expect(response.status).toBe(status);
    if (status === 200) expect(response.body).toHaveLength(1);
  });

  it('needs a session', async () => {
    expect((await request(t.server).get(`/api/goals/${goal}/rates`)).status).toBe(401);
  });
});
