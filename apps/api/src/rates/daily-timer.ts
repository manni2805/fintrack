import { calendarDateIn } from '@fintrack/shared';
import { Logger } from '@nestjs/common';
import type { Clock } from '../common/clock.js';
import { describeError } from '../http/problem-details.filter.js';

/** How far the clock of `timeZone` is ahead of UTC at `instant`, in milliseconds. */
function offsetAt(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((candidate) => candidate.type === type)?.value);
  const wall = Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second'),
  );
  return wall - (instant - (instant % 1000));
}

/**
 * The first instant after `after` at which the clocks of `timeZone` show `hour`:00, also across a
 * change to or from summer time. An hour that a change skips is not looked for: 06:00 in Berlin
 * always exists.
 */
export function nextDailyTime(after: Date, hour: number, timeZone: string): Date {
  const [year, month, day] = calendarDateIn(timeZone, after).split('-').map(Number) as [
    number,
    number,
    number,
  ];
  for (let add = 0; ; add += 1) {
    const wall = Date.UTC(year, month - 1, day + add, hour);
    // The offset at the guess is right unless a change lies between the guess and the wall time.
    const guess = wall - offsetAt(wall, timeZone);
    const instant = wall - offsetAt(guess, timeZone);
    if (instant > after.getTime()) return new Date(instant);
  }
}

/**
 * Runs a task every day at `hour`:00 in `timeZone`, in this process (ADR 0025). The next time is
 * computed after each run from the planned one, so a clock that is a little behind does not run it
 * twice in one morning, and a day of 23 or 25 hours keeps the hour. The timer never keeps the
 * process alive.
 */
export class DailyTimer {
  private readonly logger = new Logger('Rates');
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(
    private readonly clock: Clock,
    private readonly hour: number,
    private readonly timeZone: string,
  ) {}

  start(task: () => Promise<unknown>): void {
    this.stopped = false;
    this.schedule(task, this.clock.now());
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private schedule(task: () => Promise<unknown>, after: Date): void {
    const planned = nextDailyTime(after, this.hour, this.timeZone);
    const delay = Math.max(0, planned.getTime() - this.clock.now().getTime());
    this.timer = setTimeout(() => void this.fire(task, planned), delay);
    this.timer.unref?.();
  }

  private async fire(task: () => Promise<unknown>, planned: Date): Promise<void> {
    try {
      await task();
    } catch (error) {
      this.logger.error('The daily task failed', describeError(error));
    }
    if (this.stopped) return;
    const now = this.clock.now();
    this.schedule(task, now > planned ? now : planned);
  }
}
