import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CLOCK, type Clock } from '../common/clock.js';
import { lockHousehold } from '../households/access/household-access.js';
import {
  DAY_TABLE,
  daysParameter,
  householdToday,
  readTimeZones,
} from '../households/household-day.js';
import { describeError } from '../http/problem-details.filter.js';
import { NotificationsRun } from '../notifications/notifications-run.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { QuarterHourTimer, morningBegan } from './morning-timer.js';
import { asOnePushBatch } from '../push/push-outbox.js';
import { bookDueDates } from './rate-booking.js';
import { Rate } from './rate.entity.js';

/**
 * The key of the PostgreSQL advisory lock that one run holds, so that a second API process skips its
 * run (ADR 0025). Never change it while two versions may run side by side.
 */
export const RATES_RUN_LOCK = 1_797_290_000;

/** The name of this job in `job_run` (data model: background jobs). */
export const RATES_RUN_JOB = 'rates.run';

/** What one run did; counts only, so it can be logged. */
export interface RatesRunResult {
  /** Another process was running. */
  skipped: boolean;
  /** The active rates that had a date up to today. */
  rates: number;
  booked: number;
  ended: number;
  failed: number;
}

/**
 * Books the due dates of the savings rates (data model: job `rates.run`, ADR 0025, ADR 0032): of
 * every household at the start of the API, so dates missed while it was down are caught up, and then
 * of each household when it is 06:00 in its time zone, in the API process until pg-boss arrives.
 *
 * The run holds an advisory lock for its whole length; a second process skips. Each rate is booked in
 * its own transaction under the lock of its household, like a write of a user, so a rate that fails
 * leaves no half booking and does not stop the others. It is retried by the next run.
 */
@Injectable()
export class RatesRun implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Rates');
  private readonly timer: QuarterHourTimer;
  /** The time zones in which a rate failed and was not made up for yet. */
  private readonly failedIn = new Set<string>();
  /** The run of every household at the start failed as a whole; the next morning makes up for it. */
  private allFailed = false;

  constructor(
    private readonly dataSource: DataSource,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly notifications: NotificationsService,
    private readonly reminders: NotificationsRun,
  ) {
    this.timer = new QuarterHourTimer(clock);
  }

  async onApplicationBootstrap(): Promise<void> {
    // Before the run: a morning that begins while it runs is not left out.
    const startedAt = this.clock.now();
    await this.daily();
    this.timer.start((since, until) => this.mornings(since, until), startedAt);
  }

  onApplicationShutdown(): void {
    this.timer.stop();
  }

  /**
   * What the timer runs: the daily run for the households whose morning began in the span. Mostly
   * there are none, and then it is one short query.
   */
  async mornings(since: Date, until: Date): Promise<void> {
    const timeZones = await readTimeZones(this.dataSource.manager);
    const began = timeZones.filter((timeZone) => morningBegan(timeZone, since, until));
    if (began.length > 0) await this.daily(this.allFailed ? undefined : began);
  }

  /**
   * The savings rates, then the reminders (ADR 0026), which need the rates as they are after the
   * run; of every household, or of those with one of `timeZones`. Neither throws. For Web Push both
   * are one batch, so a user gets a few messages of a run at most.
   */
  async daily(timeZones?: readonly string[]): Promise<void> {
    await asOnePushBatch(async () => {
      await this.run(timeZones);
      await this.reminders.run(timeZones);
    });
  }

  /** One run; failures are logged and retried by the next run of the household. */
  async run(timeZones?: readonly string[]): Promise<RatesRunResult> {
    const result: RatesRunResult = { skipped: false, rates: 0, booked: 0, ended: 0, failed: 0 };
    const runner = this.dataSource.createQueryRunner();
    try {
      await runner.connect();
      const [{ locked }] = (await runner.query('SELECT pg_try_advisory_lock($1) AS locked', [
        RATES_RUN_LOCK,
      ])) as [{ locked: boolean }];
      if (!locked) {
        this.logger.log('Savings rates run skipped: another process is running it');
        return { ...result, skipped: true };
      }
      try {
        const all = await readTimeZones(this.dataSource.manager);
        await this.bookAll(result, timeZones ?? all);
        if (timeZones === undefined) this.allFailed = false;
        // A time zone that no household has any more is nothing to wait for.
        for (const name of this.failedIn) if (!all.includes(name)) this.failedIn.delete(name);
        if (!this.allFailed && this.failedIn.size === 0) await this.recordSuccess();
      } finally {
        await runner.query('SELECT pg_advisory_unlock($1)', [RATES_RUN_LOCK]);
      }
      this.logger.log('Savings rates run', { ...result });
    } catch (error) {
      if (timeZones === undefined) this.allFailed = true;
      else for (const name of timeZones) this.failedIn.add(name);
      this.logger.error('Savings rates run failed', describeError(error));
    } finally {
      await runner.release();
    }
    return result;
  }

  /**
   * For the status of the administration (S34): everything that was due up to now is booked, also in
   * the time zones whose morning was earlier. After the bookings and in no transaction with them:
   * if it fails, they stay, and the next good run writes it.
   */
  private async recordSuccess(): Promise<void> {
    try {
      await this.dataSource.query(
        `INSERT INTO job_run (job, succeeded_at) VALUES ($1, $2)
         ON CONFLICT (job) DO UPDATE SET succeeded_at = excluded.succeeded_at`,
        [RATES_RUN_JOB, this.clock.now()],
      );
    } catch (error) {
      this.logger.error('Recording the savings rates run failed', describeError(error));
    }
  }

  private async bookAll(result: RatesRunResult, timeZones: readonly string[]): Promise<void> {
    const now = this.clock.now();
    // A rate whose dates all lie after today has nothing to do, nor one that ran today.
    const due = (await this.dataSource.query(
      `SELECT rate.household_id, rate.id, household.time_zone
         FROM rate
         JOIN household ON household.id = rate.household_id
         JOIN ${DAY_TABLE} ON day.time_zone = household.time_zone
        WHERE rate.status = 'active' AND rate.start_date <= day.today
          AND (rate.last_run_on IS NULL OR rate.last_run_on < day.today)
        ORDER BY rate.created_at, rate.id`,
      [daysParameter(timeZones, now)],
    )) as { household_id: string; id: string; time_zone: string }[];
    result.rates = due.length;
    for (const name of timeZones) this.failedIn.delete(name);
    for (const { household_id: householdId, id, time_zone: timeZone } of due) {
      try {
        await this.dataSource.transaction(async (manager) => {
          await lockHousehold(manager, householdId);
          // As it is now: a user may have edited, ended or deleted it meanwhile.
          const rate = await manager.findOneBy(Rate, { householdId, id });
          if (rate === null || rate.status !== 'active') return;
          const today = await householdToday(manager, householdId, now);
          const run = await bookDueDates(manager, rate, { today, now });
          // In the transaction of the bookings: told once they are made, never without them.
          await this.notifications.rateExecuted(manager, rate, run.bookedDates);
          await this.notifications.goalsReached(manager, householdId, run.events, null);
          result.booked += run.booked;
          if (run.ended) result.ended += 1;
        });
      } catch (error) {
        result.failed += 1;
        this.failedIn.add(timeZone);
        // No ids or amounts in the log (ADR 0019).
        this.logger.error('Booking a savings rate failed', describeError(error));
      }
    }
  }
}
