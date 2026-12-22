import { randomUUID } from 'node:crypto';
import { ErrorCode, type RateInfo } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Person } from './account-support.js';
import { RatesTestApp } from './rate-support.js';
import { seedAccount, seedBooking, seedGoal, seedRate } from './support.js';
import { inTimeZone } from './time-zone.js';

describe('GET /api/households/:hid/rates (S08)', () => {
  inTimeZone('Pacific/Apia');
  const t = new RatesTestApp();
  let hid: string;
  let car: string;
  let trip: string;

  beforeAll(() => t.start());
  afterAll(() => t.stop());
  beforeEach(async () => {
    hid = await t.household();
    const account = await seedAccount(t.app, hid);
    car = await seedGoal(t.app, hid, account);
    trip = await seedGoal(t.app, hid, account);
  });
  afterEach(() => vi.restoreAllMocks());

  const list = (person: Person, household = hid) =>
    t.send(person, 'get', `/households/${household}/rates`);
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 14, 8, minute));

  it('lists the rates of every goal: active first, then ended, by when they were made, then id', async () => {
    const ended = { status: 'ended', endedAt: '2026-12-01' } as const;
    const twins = [randomUUID(), randomUUID()].sort();
    const oldEnded = await seedRate(t.app, hid, trip, { ...ended, createdAt: at(0) });
    const newEnded = await seedRate(t.app, hid, car, { ...ended, createdAt: at(3) });
    await seedRate(t.app, hid, trip, { id: twins[1]!, createdAt: at(2) });
    await seedRate(t.app, hid, car, { id: twins[0]!, createdAt: at(2) });
    const first = await seedRate(t.app, hid, trip, { createdAt: at(1) });

    const response = await list('viewer');
    expect(response.status).toBe(200);
    const rates = response.body as RateInfo[];
    expect(rates.map(({ id }) => id)).toEqual([first, ...twins, oldEnded, newEnded]);
    expect(rates.map(({ goalId }) => goalId)).toEqual([trip, car, trip, trip, car]);
  });

  it('answers each rate as the list of its goal does', async () => {
    const rate = await seedRate(t.app, hid, car, { executedCount: 1, lastRunOn: '2026-12-14' });
    await seedBooking(t.app, hid, car, { source: 'rate', rateId: rate, amountCents: 4_600 });
    const ofGoal = (await t.send('viewer', 'get', `/goals/${car}/rates`)).body as RateInfo[];
    expect(ofGoal[0]).toMatchObject({ id: rate, bookedCents: 4_600 });
    expect((await list('viewer')).body).toEqual(ofGoal);
  });

  it('reads them with one query, however many goals there are', async () => {
    await seedRate(t.app, hid, car);
    await seedRate(t.app, hid, trip);
    const queries: string[] = [];
    const logger = t.dataSource.logger;
    vi.spyOn(logger, 'logQuery').mockImplementation((query) => void queries.push(query));
    expect((await list('viewer')).body).toHaveLength(2);
    expect(queries.filter((query) => /FROM "rate"/.test(query))).toHaveLength(1);
  });

  it('answers an empty list without rates, and none of another household', async () => {
    const other = await t.household();
    await seedRate(t.app, other, await seedGoal(t.app, other, await seedAccount(t.app, other)));
    expect((await list('viewer')).body).toEqual([]);
  });

  it('answers 404 for another, a missing and a malformed household', async () => {
    await seedRate(t.app, hid, car);
    for (const [person, household] of [
      ['stranger', hid],
      ['admin', randomUUID()],
      ['admin', 'not-a-uuid'],
    ] as const) {
      const response = await list(person, household);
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
    ['editor', { goals: false }, 404],
    ['viewer', {}, 200],
  ])('answers %s with the sharing %j: %i', async (person, sharing, status) => {
    const household = await t.household(sharing);
    const goal = await seedGoal(t.app, household, await seedAccount(t.app, household));
    await seedRate(t.app, household, goal);
    const response = await list(person, household);
    expect(response.status).toBe(status);
    if (status === 200) expect(response.body).toHaveLength(1);
  });

  it('needs a session', async () => {
    expect((await request(t.server).get(`/api/households/${hid}/rates`)).status).toBe(401);
  });
});
