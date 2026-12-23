import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QuarterHourTimer, morningBegan } from './morning-timer.js';

const BERLIN = 'Europe/Berlin';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const at = (iso: string) => new Date(iso);

/** The quarters of an hour of `days` days at which a morning begins in `timeZone`. */
function mornings(timeZone: string, start: string, days: number): string[] {
  const found: string[] = [];
  for (let time = Date.parse(start); time < Date.parse(start) + days * DAY; time += 15 * MINUTE) {
    const until = new Date(time + 15 * MINUTE);
    if (morningBegan(timeZone, new Date(time), until)) found.push(until.toISOString());
  }
  return found;
}

describe('morningBegan', () => {
  it.each([
    // Winter, UTC+1, and summer, UTC+2.
    [BERLIN, '2027-01-10T00:00Z', ['2027-01-10T05:00:00.000Z', '2027-01-11T05:00:00.000Z']],
    [BERLIN, '2027-07-01T00:00Z', ['2027-07-01T04:00:00.000Z', '2027-07-02T04:00:00.000Z']],
    // 23 hours apart when the clocks go forward, 25 when they go back.
    [BERLIN, '2027-03-27T00:00Z', ['2027-03-27T05:00:00.000Z', '2027-03-28T04:00:00.000Z']],
    [BERLIN, '2027-10-30T00:00Z', ['2027-10-30T04:00:00.000Z', '2027-10-31T05:00:00.000Z']],
    // Half and quarter hours.
    ['Asia/Kolkata', '2027-01-10T00:00Z', ['2027-01-10T00:30:00.000Z', '2027-01-11T00:30:00.000Z']],
    [
      'Asia/Kathmandu',
      '2027-01-10T00:00Z',
      ['2027-01-10T00:15:00.000Z', '2027-01-11T00:15:00.000Z'],
    ],
    // The ends of the world.
    [
      'Pacific/Kiritimati',
      '2027-01-10T00:00Z',
      ['2027-01-10T16:00:00.000Z', '2027-01-11T16:00:00.000Z'],
    ],
    [
      'Pacific/Pago_Pago',
      '2027-01-10T00:00Z',
      ['2027-01-10T17:00:00.000Z', '2027-01-11T17:00:00.000Z'],
    ],
    // A name this server does not know: the morning of Berlin.
    [
      'Mars/Olympus_Mons',
      '2027-01-10T00:00Z',
      ['2027-01-10T05:00:00.000Z', '2027-01-11T05:00:00.000Z'],
    ],
  ])('finds 06:00 in %s once a day from %s', (timeZone, start, expected) => {
    expect(mornings(timeZone, start, 2)).toEqual(expected);
  });

  it('needs no finer steps: every time zone is whole quarters of an hour away from UTC', () => {
    for (const timeZone of Intl.supportedValuesOf('timeZone')) {
      for (const instant of ['2027-01-10T00:00Z', '2027-07-10T00:00Z']) {
        const minute = new Intl.DateTimeFormat('en-US', { timeZone, minute: 'numeric' }).format(
          at(instant),
        );
        expect(Number(minute) % 15, timeZone).toBe(0);
      }
    }
  });

  it('is false before 06:00, and for a span in which 06:00 was before', () => {
    expect(morningBegan(BERLIN, at('2027-01-09T23:30Z'), at('2027-01-10T04:59:59.999Z'))).toBe(
      false,
    );
    expect(morningBegan(BERLIN, at('2027-01-10T05:00Z'), at('2027-01-11T04:45Z'))).toBe(false);
  });
});

describe('QuarterHourTimer', () => {
  const clock = { now: () => new Date() };

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Lets the timer fire `count` times; the spans it handed to `task`. */
  async function spans(
    start: string,
    count: number,
    task: (call: number) => void = () => undefined,
  ): Promise<string[]> {
    vi.setSystemTime(at(start));
    const seen: string[] = [];
    const timer = new QuarterHourTimer(clock);
    timer.start(async (since, until) => {
      seen.push(`${since.toISOString().slice(11, 19)}-${until.toISOString().slice(11, 19)}`);
      task(seen.length);
    }, at(start));
    for (let fired = 0; fired < count; fired += 1) await vi.advanceTimersToNextTimerAsync();
    timer.stop();
    return seen;
  }

  it('wakes up at every quarter of an hour, and its spans leave nothing out', async () => {
    expect(await spans('2027-01-10T12:07:30Z', 3)).toEqual([
      '12:07:30-12:15:00',
      '12:15:00-12:30:00',
      '12:30:00-12:45:00',
    ]);
  });

  it('goes on with the time that passed while a task took long', async () => {
    const seen = await spans('2027-01-10T12:00:00Z', 2, (call) => {
      if (call === 1) vi.setSystemTime(at('2027-01-10T12:40:00Z'));
    });
    expect(seen).toEqual(['12:00:00-12:15:00', '12:15:00-12:45:00']);
  });

  it('hands the span over again after a task failed', async () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const seen = await spans('2027-01-10T12:00:00Z', 3, (call) => {
      if (call === 1) throw new Error('failed');
    });
    expect(seen).toEqual(['12:00:00-12:15:00', '12:00:00-12:30:00', '12:30:00-12:45:00']);
    expect(logged).toHaveBeenCalledWith(
      'Looking for households to book failed',
      expect.objectContaining({ errorName: 'Error' }),
    );
    logged.mockRestore();
  });

  it('does not wake up twice for one quarter when the clock is a little behind', async () => {
    const seen = await spans('2027-01-10T12:00:00Z', 2, () =>
      vi.setSystemTime(new Date(Date.now() - 1)),
    );
    expect(seen).toEqual(['12:00:00-12:15:00', '12:15:00-12:30:00']);
  });

  it('stops', async () => {
    const task = vi.fn(async () => undefined);
    const timer = new QuarterHourTimer(clock);
    timer.start(task, clock.now());
    timer.stop();
    await vi.advanceTimersByTimeAsync(DAY);
    expect(task).not.toHaveBeenCalled();
  });
});
