import type { OverviewResponse } from '@fintrack/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { BookingsTestApp } from './booking-support.js';
import { TestClock, seedAccount, seedBooking, seedGoal } from './support.js';
import { inTimeZone } from './time-zone.js';

/** The last second of the year in Berlin. */
class NewYearApp extends BookingsTestApp {
  override readonly clock = new TestClock(new Date('2026-12-31T22:59:59.000Z'));
}

// Neither the time zone of the process (already 1 January) nor UTC decides about the month.
inTimeZone('Pacific/Apia');
const t = new NewYearApp();
beforeAll(() => t.start());
afterAll(() => t.stop());

it('counts "Paid in" from the first day of the month in Europe/Berlin', async () => {
  const hid = await t.household();
  const goal = await seedGoal(t.app, hid, await seedAccount(t.app, hid));
  await seedBooking(t.app, hid, goal, { bookingDate: '2026-12-31', amountCents: 100 });
  await seedBooking(t.app, hid, goal, { bookingDate: '2027-01-01', amountCents: 2_000 });
  const paidIn = async () => {
    const response = await t.send('viewer', 'get', `/households/${hid}/overview`);
    return (response.body as OverviewResponse).paidIn;
  };

  expect(await paidIn()).toEqual({ month: '2026-12', totalCents: 100 });
  // Midnight in Berlin, 23:00 on 31 December in UTC.
  t.clock.advance(1_000);
  expect(await paidIn()).toEqual({ month: '2027-01', totalCents: 2_000 });
});

it('takes the month of the time zone of the household', async () => {
  const hid = await t.household();
  const goal = await seedGoal(t.app, hid, await seedAccount(t.app, hid));
  await seedBooking(t.app, hid, goal, { bookingDate: '2026-12-31', amountCents: 100 });
  await seedBooking(t.app, hid, goal, { bookingDate: '2027-01-01', amountCents: 2_000 });
  // Midnight in Berlin: still December in New York, January in Tokyo.
  t.clock.set(new Date('2026-12-31T23:00:00Z'));
  for (const [timeZone, month, totalCents] of [
    ['America/New_York', '2026-12', 100],
    ['Asia/Tokyo', '2027-01', 2_000],
  ] as const) {
    await t.dataSource.query('UPDATE household SET time_zone = $2 WHERE id = $1', [hid, timeZone]);
    const body = (await t.send('viewer', 'get', `/households/${hid}/overview`))
      .body as OverviewResponse;
    expect(body.paidIn, timeZone).toEqual({ month, totalCents });
  }
});
