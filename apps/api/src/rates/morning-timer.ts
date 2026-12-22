import { knownTimeZone } from '@fintrack/shared';
import { Logger } from '@nestjs/common';
import type { Clock } from '../common/clock.js';
import { describeError } from '../http/problem-details.filter.js';

/** The hour of the daily run in the time zone of a household (ADR 0031). */
export const RUN_HOUR = 6;

const DAY = 24 * 60 * 60 * 1000;
/** Every time zone is a multiple of this ahead of UTC or behind it, so 06:00 is always hit. */
const QUARTER = 15 * 60 * 1000;

/** The day of the last 06:00 on the clocks of `timeZone`, as a number that grows with the days. */
function lastMorning(timeZone: string, instant: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: knownTimeZone(timeZone),
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((candidate) => candidate.type === type)?.value);
  const day = Date.UTC(part('year'), part('month') - 1, part('day'));
  return part('hour') < RUN_HOUR ? day - DAY : day;
}

/**
 * Whether the clocks of `timeZone` reached 06:00 after `since` and by `until`. It compares what the
 * clocks show, so a day of 23 or 25 hours keeps the hour, and a morning whose 06:00 a change of the
 * clocks skips begins right after the change.
 */
export const morningBegan = (timeZone: string, since: Date, until: Date): boolean =>
  lastMorning(timeZone, until) > lastMorning(timeZone, since);

/**
 * Wakes up at every quarter of an hour, in this process (ADR 0031), and hands the task the time
 * since it last went well. The spans leave nothing out: a run that takes long, a computer that
 * slept or a task that failed makes the next span longer. The next time is computed from the planned
 * one, so a clock that is a little behind does not wake it twice for one quarter. The timer never
 * keeps the process alive.
 */
export class QuarterHourTimer {
  private readonly logger = new Logger('Rates');
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(private readonly clock: Clock) {}

  /** `since`: up to when everything is done already. */
  start(task: (since: Date, until: Date) => Promise<unknown>, since: Date): void {
    this.stopped = false;
    this.schedule(task, since, since);
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private schedule(
    task: (since: Date, until: Date) => Promise<unknown>,
    since: Date,
    after: Date,
  ): void {
    const planned = new Date((Math.floor(after.getTime() / QUARTER) + 1) * QUARTER);
    const delay = Math.max(0, planned.getTime() - this.clock.now().getTime());
    this.timer = setTimeout(() => void this.fire(task, since, planned), delay);
    this.timer.unref?.();
  }

  private async fire(
    task: (since: Date, until: Date) => Promise<unknown>,
    since: Date,
    planned: Date,
  ): Promise<void> {
    const later = (time: Date) => (time > planned ? time : planned);
    const until = later(this.clock.now());
    let done = until;
    try {
      await task(since, until);
    } catch (error) {
      done = since;
      this.logger.error('Looking for households to book failed', describeError(error));
    }
    if (this.stopped) return;
    this.schedule(task, done, later(this.clock.now()));
  }
}
