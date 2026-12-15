import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Person } from './account-support.js';
import { RatesTestApp } from './rate-support.js';
import { SAME_ORIGIN, seedAccount, seedBooking, seedGoal, seedRate } from './support.js';
import { inTimeZone } from './time-zone.js';

describe('POST /api/rates/:id/end (B07)', () => {
  inTimeZone('Pacific/Apia');
  const t = new RatesTestApp();
  let hid: string;
  let goal: string;
  let rate: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    goal = await seedGoal(t.app, hid, await seedAccount(t.app, hid));
    rate = await seedRate(t.app, hid, goal, {
      startDate: '2026-11-14',
      executedCount: 2,
      lastRunOn: '2026-12-14',
    });
    await seedBooking(t.app, hid, goal, { source: 'rate', rateId: rate, amountCents: 4_500 });
  });

  const end = (person: Person, id = rate) => t.send(person, 'post', `/rates/${id}/end`).send({});

  it('ends the rate today and keeps its bookings', async () => {
    const response = await end('editor');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      rate: expect.objectContaining({
        id: rate,
        status: 'ended',
        endedAt: '2026-12-14',
        executedCount: 2,
        bookedCents: 4_500,
        nextDate: null,
      }),
      goals: [expect.objectContaining({ id: goal, savedCents: 4_500 })],
      events: [],
    });
    expect((await t.storedRates(hid))[0]).toMatchObject({
      status: 'ended',
      endedAt: '2026-12-14',
      lastRunOn: '2026-12-14',
    });
    expect(await t.storedBookings(hid)).toHaveLength(1);
  });

  it('answers an ended rate as it is', async () => {
    const ended = await seedRate(t.app, hid, goal, { status: 'ended', endedAt: '2026-12-01' });
    const response = await end('editor', ended);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ rate: { id: ended, endedAt: '2026-12-01' } });
  });

  it('answers 404 for a rate that is missing or of another household', async () => {
    const other = t.users.stranger.householdId;
    const foreign = await seedRate(
      t.app,
      other,
      await seedGoal(t.app, other, await seedAccount(t.app, other)),
    );
    for (const id of [randomUUID(), foreign, 'not-a-uuid']) {
      expect((await end('editor', id)).status).toBe(404);
    }
    expect((await end('stranger')).status).toBe(404);
    expect((await t.storedRates(other))[0]).toMatchObject({ status: 'active' });
  });

  it.each<[Person, { goals?: boolean; rates?: boolean }, number]>([
    ['admin', { goals: false, rates: false }, 200],
    ['editor', {}, 200],
    ['editor', { rates: false }, 404],
    ['editor', { goals: false }, 404],
    ['viewer', {}, 403],
    ['viewer', { rates: false }, 404],
  ])('answers %s with the sharing %j: %i', async (person, sharing, status) => {
    const household = await t.household(sharing);
    const id = await seedRate(
      t.app,
      household,
      await seedGoal(t.app, household, await seedAccount(t.app, household)),
    );
    expect((await end(person, id)).status).toBe(status);
    expect((await t.storedRates(household))[0]?.status).toBe(status === 200 ? 'ended' : 'active');
  });

  it('needs a session and the CSRF token', async () => {
    const path = `/api/rates/${rate}/end`;
    expect((await request(t.server).post(path).set(SAME_ORIGIN).send({})).status).toBe(401);
    const forged = await end('admin').set('X-CSRF-Token', 'forged');
    expect(forged.status).toBe(403);
    expect(forged.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
    expect((await t.storedRates(hid))[0]).toMatchObject({ status: 'active' });
  });
});
