import { RATES_TIME_ZONE, rateToday } from '@fintrack/shared';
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
import { describeError } from '../http/problem-details.filter.js';
import { NotificationsRun } from '../notifications/notifications-run.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { asOnePushBatch } from '../push/push-outbox.js';
import { DailyTimer } from './daily-timer.js';
import { bookDueDates } from './rate-booking.js';
import { Rate } from './rate.entity.js';

/**
 * The key of the PostgreSQL advisory lock that one run holds, so that a second API process skips its
 * run (ADR 0025). Never change it while two versions may run side by side.
 */
export const RATES_RUN_LOCK = 1_797_290_000;

/** The name of this job in `job_run` (data model: background jobs). */
export const RATES_RUN_JOB = 'rates.run';

/** The hour of the daily run in `RATES_TIME_ZONE`. */
const RUN_HOUR = 6;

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
 * Books the due dates of all savings rates (data model: job `rates.run`, ADR 0025): once at the
 * start of the API, so dates missed while it was down are caught up, and then every day at 06:00 in
 * Europe/Berlin, in the API process until pg-boss arrives.
 *
 * The run holds an advisory lock for its whole length; a second process skips. Each rate is booked in
 * its own transaction under the lock of its household, like a write of a user, so a rate that fails
 * leaves no half booking and does not stop the others. It is retried by the next run.
 */
@Injectable()
export class RatesRun implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Rates');
  private readonly timer: DailyTimer;

  constructor(
    private readonly dataSource: DataSource,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly notifications: NotificationsService,
    private readonly reminders: NotificationsRun,
  ) {
    this.timer = new DailyTimer(clock, RUN_HOUR, RATES_TIME_ZONE);
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.daily();
    this.timer.start(() => this.daily());
  }

  onApplicationShutdown(): void {
    this.timer.stop();
  }

  /**
   * What the timer runs: the savings rates, then the reminders (ADR 0026), which need the rates as
   * they are after the run. Neither throws. For Web Push both are one batch, so a user gets a few
   * messages of a day at most.
   */
  async daily(): Promise<void> {
    await asOnePushBatch(async () => {
      await this.run();
      await this.reminders.run();
    });
  }

  /** One run; failures are logged and retried by the next run. */
  async run(): Promise<RatesRunResult> {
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
        await this.bookAll(result);
        if (result.failed === 0) await this.recordSuccess();
      } finally {
        await runner.query('SELECT pg_advisory_unlock($1)', [RATES_RUN_LOCK]);
      }
      this.logger.log('Savings rates run', { ...result });
    } catch (error) {
      this.logger.error('Savings rates run failed', describeError(error));
    } finally {
      await runner.release();
    }
    return result;
  }

  /**
   * For the status of the administration (S34). After the bookings and in no transaction with them:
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

  private async bookAll(result: RatesRunResult): Promise<void> {
    const now = this.clock.now();
    const today = rateToday(now);
    // A rate whose dates all lie after today has nothing to do, nor one that ran today.
    const due = (await this.dataSource.query(
      `SELECT household_id, id FROM rate
        WHERE status = 'active' AND start_date <= $1 AND (last_run_on IS NULL OR last_run_on < $1)
        ORDER BY created_at, id`,
      [today],
    )) as { household_id: string; id: string }[];
    result.rates = due.length;
    for (const { household_id: householdId, id } of due) {
      try {
        await this.dataSource.transaction(async (manager) => {
          await lockHousehold(manager, householdId);
          // As it is now: a user may have edited, ended or deleted it meanwhile.
          const rate = await manager.findOneBy(Rate, { householdId, id });
          if (rate === null || rate.status !== 'active') return;
          const run = await bookDueDates(manager, rate, { today, now });
          // In the transaction of the bookings: told once they are made, never without them.
          await this.notifications.rateExecuted(manager, rate, run.bookedDates);
          await this.notifications.goalsReached(manager, householdId, run.events, null);
          result.booked += run.booked;
          if (run.ended) result.ended += 1;
        });
      } catch (error) {
        result.failed += 1;
        // No ids or amounts in the log (ADR 0019).
        this.logger.error('Booking a savings rate failed', describeError(error));
      }
    }
  }
}
