import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DailyTimer, nextDailyTime } from './daily-timer.js';

const BERLIN = 'Europe/Berlin';
const at = (iso: string) => new Date(iso);

describe('nextDailyTime', () => {
  it.each([
    // Winter time, UTC+1: 06:00 is 05:00 UTC.
    ['2027-01-10T04:59:59.999Z', '2027-01-10T05:00:00.000Z'],
    ['2027-01-10T05:00:00.000Z', '2027-01-11T05:00:00.000Z'],
    ['2027-01-10T23:30:00.000Z', '2027-01-11T05:00:00.000Z'],
    // Summer time, UTC+2: 06:00 is 04:00 UTC.
    ['2027-07-01T03:00:00.000Z', '2027-07-01T04:00:00.000Z'],
    ['2027-07-01T22:30:00.000Z', '2027-07-02T04:00:00.000Z'],
    // The night the clocks go forward (28 March 2027) and back (31 October 2027).
    ['2027-03-27T05:00:00.000Z', '2027-03-28T04:00:00.000Z'],
    ['2027-03-28T01:30:00.000Z', '2027-03-28T04:00:00.000Z'],
    ['2027-10-30T04:00:00.000Z', '2027-10-31T05:00:00.000Z'],
    ['2027-10-31T00:30:00.000Z', '2027-10-31T05:00:00.000Z'],
    // New Year's Eve in Berlin, still the old year in UTC.
    ['2026-12-31T23:30:00.000Z', '2027-01-01T05:00:00.000Z'],
  ])('after %s is %s', (after, next) => {
    expect(nextDailyTime(at(after), 6, BERLIN).toISOString()).toBe(next);
  });

  it('works in other zones', () => {
    expect(nextDailyTime(at('2027-01-10T12:00:00Z'), 6, 'UTC').toISOString()).toBe(
      '2027-01-11T06:00:00.000Z',
    );
    expect(nextDailyTime(at('2027-01-10T12:00:00Z'), 6, 'Pacific/Apia').toISOString()).toBe(
      '2027-01-10T17:00:00.000Z',
    );
  });
});

describe('DailyTimer', () => {
  const clock = { now: () => new Date() };

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Lets the timer fire `count` times and returns when it did. */
  async function fires(start: string, count: number): Promise<string[]> {
    vi.setSystemTime(at(start));
    const times: string[] = [];
    const timer = new DailyTimer(clock, 6, BERLIN);
    timer.start(async () => {
      times.push(new Date().toISOString());
    });
    for (let fired = 0; fired < count; fired += 1) {
      await vi.advanceTimersToNextTimerAsync();
    }
    timer.stop();
    return times;
  }

  it('fires every day at 06:00 in Berlin, 23 hours apart when the clocks go forward', async () => {
    expect(await fires('2027-03-26T12:00:00Z', 3)).toEqual([
      '2027-03-27T05:00:00.000Z',
      '2027-03-28T04:00:00.000Z',
      '2027-03-29T04:00:00.000Z',
    ]);
  });

  it('fires 25 hours apart when the clocks go back', async () => {
    expect(await fires('2027-10-29T12:00:00Z', 3)).toEqual([
      '2027-10-30T04:00:00.000Z',
      '2027-10-31T05:00:00.000Z',
      '2027-11-01T05:00:00.000Z',
    ]);
  });

  it('keeps firing after a task failed, and not twice for one morning', async () => {
    vi.setSystemTime(at('2027-01-10T12:00:00Z'));
    let calls = 0;
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const timer = new DailyTimer(clock, 6, BERLIN);
    timer.start(async () => {
      calls += 1;
      // Ends a moment early, as a slow clock would make it seem.
      vi.setSystemTime(new Date(Date.now() - 1));
      throw new Error('failed');
    });
    await vi.advanceTimersToNextTimerAsync();
    await vi.advanceTimersToNextTimerAsync();
    expect(calls).toBe(2);
    expect(logged).toHaveBeenCalledWith(
      'The daily task failed',
      expect.objectContaining({ errorName: 'Error' }),
    );
    logged.mockRestore();
    expect(new Date().toISOString()).toBe('2027-01-12T04:59:59.999Z');
    timer.stop();
  });

  it('stops', async () => {
    vi.setSystemTime(at('2027-01-10T12:00:00Z'));
    const task = vi.fn(async () => undefined);
    const timer = new DailyTimer(clock, 6, BERLIN);
    timer.start(task);
    timer.stop();
    await vi.advanceTimersByTimeAsync(48 * 60 * 60 * 1000);
    expect(task).not.toHaveBeenCalled();
  });
});
