import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationsService } from '../../src/notifications/notifications.service.js';
import { RatesRun } from '../../src/rates/rates-run.js';
import type { Rate } from '../../src/rates/rate.entity.js';
import { RatesTestApp, type RateWriteBody } from './rate-support.js';
import { captureLogs, seedAccount, seedGoal, seedRate } from './support.js';
import { inTimeZone } from './time-zone.js';
import { uuidv7 } from '../../src/common/uuid.js';

const MINUTE = 60 * 1000;
const DAILY = { type: 'custom', every: 1, unit: 'day' } as const;

/**
 * The savings rates of households in different time zones (ADR 0032): each one is booked on its own
 * day, when it is 06:00 there, and a change of the time zone books no date twice and skips none.
 */
describe('savings rates and the time zone of the household', () => {
  inTimeZone('Pacific/Apia');
  const t = new RatesTestApp();
  let run: RatesRun;
  let hid: string;
  let goal: string;

  beforeAll(async () => {
    await t.start();
    run = t.app.get(RatesRun);
  });
  afterAll(() => t.stop());
  beforeEach(async () => {
    t.clock.set(new Date('2026-12-14T09:00:00Z'));
    await t.dataSource.query(`UPDATE rate SET status = 'ended', ended_at = '2026-12-01'`);
    await t.dataSource.query(`UPDATE household SET time_zone = 'Europe/Berlin'`);
    hid = await t.household();
    goal = await seedGoal(t.app, hid, await seedAccount(t.app, hid), { targetCents: 10_000_000 });
  });

  const seed = (values: Partial<Rate> = {}, householdId = hid, goalId = goal) =>
    seedRate(t.app, householdId, goalId, { rhythm: DAILY, startDate: '2026-12-13', ...values });
  /** As an admin does it on the page of the household. */
  const move = async (timeZone: string, householdId = hid) => {
    const response = await t
      .send('admin', 'patch', `/households/${householdId}`)
      .send({ timeZone });
    expect(response.status).toBe(200);
  };
  /** A name that only another version knows, or no longer. */
  const store = (timeZone: string, householdId = hid) =>
    t.dataSource.query('UPDATE household SET time_zone = $2 WHERE id = $1', [
      householdId,
      timeZone,
    ]);
  const dates = async (householdId = hid) =>
    (await t.storedBookings(householdId)).map(({ bookingDate }) => bookingDate).sort();
  /** Every quarter of an hour from the clock of the tests to `end`, as the timer does it. */
  const passUntil = async (end: string) => {
    while (t.clock.now() < new Date(end)) {
      const since = t.clock.now();
      t.clock.advance(15 * MINUTE);
      await run.mornings(since, t.clock.now());
    }
  };
  const post = (startDate: string) =>
    t
      .send('admin', 'post', `/goals/${goal}/rates`)
      .send({ id: uuidv7(t.clock.now()), amountCents: 100, rhythm: DAILY, startDate });

  describe('today', () => {
    it('is the day in the household when a rate starts', async () => {
      await move('Pacific/Kiritimati');
      t.clock.set(new Date('2026-12-14T10:30:00Z'));
      const past = await post('2026-12-14');
      expect(past.status).toBe(400);
      expect(past.body).toMatchObject({ errors: { startDate: { code: 'DATE_IN_PAST' } } });
      const today = await post('2026-12-15');
      expect(today.status).toBe(201);
      expect((today.body as RateWriteBody).rate).toMatchObject({ lastRunOn: '2026-12-15' });
      expect(await dates()).toEqual(['2026-12-15']);
    });

    it('is the day in the household when a rate ends', async () => {
      const id = await seed({ startDate: '2027-01-01' });
      await move('Pacific/Pago_Pago');
      const response = await t.send('admin', 'post', `/rates/${id}/end`);
      expect((response.body as RateWriteBody).rate).toMatchObject({ endedAt: '2026-12-13' });
    });
  });

  describe('a move', () => {
    it('to the west, where it is still yesterday, books no date twice and removes none', async () => {
      await seed();
      await move('Pacific/Kiritimati');
      t.clock.set(new Date('2026-12-14T17:00:00Z'));
      await run.run();
      const booked = ['2026-12-13', '2026-12-14', '2026-12-15'];
      expect(await dates()).toEqual(booked);

      // The 14th again: 25 hours back.
      await move('Pacific/Pago_Pago');
      expect(await dates()).toEqual(booked);
      expect(await run.run()).toMatchObject({ rates: 0, booked: 0 });
      // The rest of the 14th and the whole 15th there, with the morning of the 15th.
      await passUntil('2026-12-16T10:45:00Z');
      expect(await dates()).toEqual(booked);
      // The morning of the 16th.
      await passUntil('2026-12-16T17:00:00Z');
      expect(await dates()).toEqual([...booked, '2026-12-16']);
      expect((await t.storedRates(hid))[0]).toMatchObject({
        executedCount: 4,
        lastRunOn: '2026-12-16',
      });
    });

    it('to the west, then edited, does not book the days again that are today once more', async () => {
      await seed();
      await move('Pacific/Kiritimati');
      t.clock.set(new Date('2026-12-14T17:00:00Z'));
      await run.run();
      await move('Pacific/Pago_Pago');
      const [{ id }] = (await t.storedRates(hid)) as [Rate];
      const response = await t
        .send('admin', 'patch', `/rates/${id}`)
        .send({ startDate: '2026-12-14', amountCents: 200 });
      expect(response.status).toBe(200);
      await passUntil('2026-12-16T17:00:00Z');
      expect(await dates()).toEqual(['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16']);
    });

    it('to the east, where today jumps ahead by two days, skips no date', async () => {
      // 23:30 on the 13th, half past midnight on the 15th.
      await move('Pacific/Pago_Pago');
      t.clock.set(new Date('2026-12-14T10:30:00Z'));
      await seed({ startDate: '2026-12-12' });
      await run.run();
      expect(await dates()).toEqual(['2026-12-12', '2026-12-13']);

      await move('Pacific/Kiritimati');
      expect(await dates()).toEqual(['2026-12-12', '2026-12-13']);
      // Its next morning is the one of the 15th.
      await passUntil('2026-12-14T15:45:00Z');
      expect(await dates()).toEqual(['2026-12-12', '2026-12-13']);
      await passUntil('2026-12-14T16:00:00Z');
      expect(await dates()).toEqual(['2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15']);
    });

    it('to the east past the end date books the dates up to it before it ends', async () => {
      await move('Pacific/Pago_Pago');
      t.clock.set(new Date('2026-12-14T10:30:00Z'));
      await seed({
        startDate: '2026-12-13',
        endRule: { type: 'date', date: '2026-12-14' },
      });
      await move('Pacific/Kiritimati');
      await run.run();
      expect(await dates()).toEqual(['2026-12-13', '2026-12-14']);
      expect((await t.storedRates(hid))[0]).toMatchObject({
        status: 'ended',
        endedAt: '2026-12-15',
      });
    });

    it('there and back, many times in a week, books every date once', async () => {
      await seed();
      for (const [timeZone, end] of [
        ['Asia/Tokyo', '2026-12-15T03:00:00Z'],
        ['America/Los_Angeles', '2026-12-15T20:00:00Z'],
        ['Pacific/Kiritimati', '2026-12-16T20:00:00Z'],
        ['Pacific/Pago_Pago', '2026-12-17T20:00:00Z'],
        ['Asia/Kathmandu', '2026-12-19T12:00:00Z'],
        ['Europe/Berlin', '2026-12-20T12:00:00Z'],
      ] as const) {
        await move(timeZone);
        await passUntil(end);
      }
      expect(await dates()).toEqual(
        [13, 14, 15, 16, 17, 18, 19, 20].map((day) => `2026-12-${day}`),
      );
    });
  });

  describe('the morning', () => {
    it('comes to each household when it is 06:00 there', async () => {
      await move('Asia/Kathmandu');
      await seed({ startDate: '2026-12-15' });
      const berlin = await t.household();
      await seed(
        { startDate: '2026-12-15' },
        berlin,
        await seedGoal(t.app, berlin, await seedAccount(t.app, berlin)),
      );
      // 05:45 and 06:00 in Kathmandu, which is 5:45 hours ahead of UTC.
      await passUntil('2026-12-15T00:00:00Z');
      expect(await dates()).toEqual([]);
      await passUntil('2026-12-15T00:15:00Z');
      expect(await dates()).toEqual(['2026-12-15']);
      await passUntil('2026-12-15T04:45:00Z');
      expect(await dates(berlin)).toEqual([]);
      await passUntil('2026-12-15T05:00:00Z');
      expect(await dates(berlin)).toEqual(['2026-12-15']);
    });

    it('starts no run while it is not 06:00 in any household', async () => {
      const logs = await captureLogs(() => passUntil('2026-12-14T23:00:00Z'));
      expect(logs).not.toContain('run');
    });

    it('is made up for at the start of the API, in every time zone', async () => {
      await move('America/New_York');
      await seed({ startDate: '2026-12-12' });
      await run.run();
      // Four in the morning there: today is the 14th already, as at every start.
      expect(await dates()).toEqual(['2026-12-12', '2026-12-13', '2026-12-14']);
    });
  });

  describe('a name this version does not know', () => {
    it('counts as Berlin and stops nobody', async () => {
      await store('Mars/Olympus_Mons');
      await seed({ startDate: '2026-12-15' });
      const other = await t.household();
      await move('Asia/Tokyo', other);
      await seed(
        { startDate: '2026-12-15' },
        other,
        await seedGoal(t.app, other, await seedAccount(t.app, other)),
      );
      await passUntil('2026-12-15T04:45:00Z');
      expect(await dates(other)).toEqual(['2026-12-15']);
      expect(await dates()).toEqual([]);
      await passUntil('2026-12-15T05:00:00Z');
      expect(await dates()).toEqual(['2026-12-15']);
      const detail = await t.send('viewer', 'get', `/households/${hid}`);
      expect(detail.body).toMatchObject({ timeZone: 'Mars/Olympus_Mons' });
    });
  });

  describe('the time in the status (S34)', () => {
    const lastRun = async () =>
      (
        (await t.dataSource.query('SELECT succeeded_at FROM job_run')) as { succeeded_at: Date }[]
      )[0]?.succeeded_at.toISOString();

    it('waits for every time zone after a start that failed; the next morning runs for all', async () => {
      const other = await t.household();
      await move('Asia/Tokyo', other);
      await seed({ startDate: '2026-12-14' });
      const dataSource = t.app.get(DataSource);
      const runner = dataSource.createQueryRunner();
      vi.spyOn(runner, 'connect').mockRejectedValueOnce(new Error('refused by the test'));
      vi.spyOn(dataSource, 'createQueryRunner').mockReturnValueOnce(runner);
      await run.run();
      vi.restoreAllMocks();
      expect(await dates()).toEqual([]);
      // 06:00 in Tokyo, 22:00 in Berlin.
      await passUntil('2026-12-14T21:00:00Z');
      expect(await dates()).toEqual(['2026-12-14']);
      expect(await lastRun()).toBe('2026-12-14T21:00:00.000Z');
    });

    it('waits for a time zone in which a rate failed, also when another one goes well', async () => {
      await run.run();
      await move('Asia/Tokyo');
      await seed({ startDate: '2026-12-15' });
      const failing = vi
        .spyOn(t.app.get(NotificationsService), 'rateExecuted')
        .mockRejectedValueOnce(new Error('refused by the test'));
      // 06:00 in Tokyo is 21:00 UTC, in Berlin 05:00 UTC.
      await passUntil('2026-12-15T06:00:00Z');
      failing.mockRestore();
      expect(await dates()).toEqual([]);
      expect(await lastRun()).toBe('2026-12-14T09:00:00.000Z');
      await passUntil('2026-12-15T21:00:00Z');
      expect(await dates()).toEqual(['2026-12-15', '2026-12-16']);
      expect(await lastRun()).toBe('2026-12-15T21:00:00.000Z');
      await passUntil('2026-12-16T05:00:00Z');
      expect(await lastRun()).toBe('2026-12-16T05:00:00.000Z');
    });
  });
});
