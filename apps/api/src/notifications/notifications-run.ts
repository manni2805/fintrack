import {
  BALANCE_CHECK_DAYS,
  NOTIFICATION_LEADS,
  DEFAULT_TIME_ZONE,
  balanceCheckFrom,
  calendarDateIn,
  needsBalanceCheck,
} from '@fintrack/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { Account } from '../accounts/account.entity.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { readSavedGoals } from '../goals/saved-goals.js';
import { lockHousehold } from '../households/access/household-access.js';
import {
  DAY_TABLE,
  daysParameter,
  householdTimeZone,
  readTimeZones,
} from '../households/household-day.js';
import { describeError } from '../http/problem-details.filter.js';
import { nextRateDate } from '../rates/rate-schedule.js';
import { Rate } from '../rates/rate.entity.js';
import { type NotificationDraft, NotificationsService } from './notifications.service.js';

/**
 * The key of the PostgreSQL advisory lock that one run holds, so that a second API process skips its
 * run (ADR 0026). Never change it while two versions may run side by side.
 */
export const NOTIFICATIONS_RUN_LOCK = 1_797_300_000;

const DAY = 24 * 60 * 60 * 1000;
/** The longest lead time a user can choose. */
const MAX_LEAD = Math.max(...NOTIFICATION_LEADS);
/** How many days after it became due a “Check balance” is still told (ADR 0026). */
const ATTENTION_DAYS = 7;

/** What one run did; counts only, so it can be logged. */
export interface NotificationsRunResult {
  /** Another process was running. */
  skipped: boolean;
  /** The households that had something to remind of. */
  households: number;
  created: number;
  failed: number;
}

/** The day `days` days after `date` (`YYYY-MM-DD`). */
const plusDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/**
 * The daily reminders (data model: jobs `notify.*`, ADR 0026): `rateReminder` for the next deposit
 * of an active rate, `goalDue` for a goal that is not reached, both when the date is at most the
 * user's lead time ahead, and `accountAttention` once an account needs “Check balance”. `RatesRun`
 * starts it after its own run, on the same timer and at the start of the API.
 *
 * The run holds an advisory lock of its own; a second process skips. Each household is done in its
 * own transaction under its lock, like a write of a user, so one that fails does not stop the
 * others; the next run makes what it missed, and the dedupe key keeps everything else once.
 */
@Injectable()
export class NotificationsRun {
  private readonly logger = new Logger('Notifications');

  constructor(
    private readonly dataSource: DataSource,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * One run, for every household or for those with one of `timeZones` (ADR 0032); failures are logged
   * and made up for by the next run of the household.
   */
  async run(timeZones?: readonly string[]): Promise<NotificationsRunResult> {
    const result: NotificationsRunResult = { skipped: false, households: 0, created: 0, failed: 0 };
    const runner = this.dataSource.createQueryRunner();
    try {
      await runner.connect();
      const [{ locked }] = (await runner.query('SELECT pg_try_advisory_lock($1) AS locked', [
        NOTIFICATIONS_RUN_LOCK,
      ])) as [{ locked: boolean }];
      if (!locked) {
        this.logger.log('Notifications run skipped: another process is running it');
        return { ...result, skipped: true };
      }
      try {
        await this.remindAll(result, timeZones ?? (await readTimeZones(this.dataSource.manager)));
      } finally {
        await runner.query('SELECT pg_advisory_unlock($1)', [NOTIFICATIONS_RUN_LOCK]);
      }
      this.logger.log('Notifications run', { ...result });
    } catch (error) {
      this.logger.error('Notifications run failed', describeError(error));
    } finally {
      await runner.release();
    }
    return result;
  }

  private async remindAll(
    result: NotificationsRunResult,
    timeZones: readonly string[],
  ): Promise<void> {
    const now = this.clock.now();
    const unchecked = new Date(now.getTime() - BALANCE_CHECK_DAYS * DAY);
    // A day more than the window, so the date in the household decides, in the transaction.
    const longUnchecked = new Date(unchecked.getTime() - (ATTENTION_DAYS + 1) * DAY);
    // Every household that may have something to tell; the transaction decides.
    const households = (await this.dataSource.query(
      `SELECT household.id AS household_id
         FROM household
         JOIN ${DAY_TABLE} ON day.time_zone = household.time_zone
        WHERE EXISTS (SELECT 1 FROM rate WHERE household_id = household.id AND status = 'active')
           OR EXISTS (SELECT 1 FROM goal WHERE household_id = household.id
                         AND due_date > day.today AND due_date <= day.today + $2::int)
           OR EXISTS (SELECT 1 FROM account WHERE household_id = household.id
                         AND greatest(balance_updated_at, attention_ignored_at) < $3
                         AND greatest(balance_updated_at, attention_ignored_at) >= $4)
        ORDER BY household.id`,
      [daysParameter(timeZones, now), MAX_LEAD, unchecked, longUnchecked],
    )) as { household_id: string }[];
    result.households = households.length;
    for (const { household_id: householdId } of households) {
      try {
        result.created += await this.dataSource.transaction(async (manager) => {
          await lockHousehold(manager, householdId);
          const drafts = await this.drafts(manager, householdId, now);
          return this.notifications.notify(manager, householdId, drafts);
        });
      } catch (error) {
        result.failed += 1;
        // No ids, names or amounts in the log (ADR 0019).
        this.logger.error('Notifications of a household failed', describeError(error));
      }
    }
  }

  /** What the household has to remind of today, read under its lock. */
  private async drafts(
    manager: EntityManager,
    householdId: string,
    now: Date,
  ): Promise<NotificationDraft[]> {
    // As it is now: an admin may have changed the time zone meanwhile.
    const timeZone = await householdTimeZone(manager, householdId);
    const today = calendarDateIn(timeZone, now);
    const drafts: NotificationDraft[] = [];
    const ahead = (date: string | null): date is string =>
      date !== null && date > today && date <= plusDays(today, MAX_LEAD);
    const goals = new Map(
      (await readSavedGoals(manager, householdId)).map((saved) => [saved.goal.id, saved]),
    );
    const reached = (goalId: string) => {
      const saved = goals.get(goalId);
      return saved !== undefined && saved.savedCents >= saved.goal.targetCents;
    };

    for (const rate of await manager.findBy(Rate, { householdId, status: 'active' })) {
      const date = nextRateDate(rate);
      const goal = goals.get(rate.goalId)?.goal;
      // A rate that ends with its goal books nothing once the goal is reached.
      if (!ahead(date) || goal === undefined) continue;
      if (rate.endRule.type === 'goal' && reached(rate.goalId)) continue;
      drafts.push({
        kind: 'rateReminder',
        subjectId: rate.id,
        aboutDate: date,
        params: { goalName: goal.name, amountCents: rate.amountCents, date },
        target: { goalId: goal.id },
        daysAhead: daysBetween(today, date),
      });
    }

    for (const { goal, savedCents } of goals.values()) {
      if (!ahead(goal.dueDate) || reached(goal.id)) continue;
      drafts.push({
        kind: 'goalDue',
        subjectId: goal.id,
        aboutDate: goal.dueDate,
        params: {
          goalName: goal.name,
          date: goal.dueDate,
          missingCents: goal.targetCents - savedCents,
        },
        target: { goalId: goal.id },
        daysAhead: daysBetween(today, goal.dueDate),
      });
    }

    for (const account of await manager.findBy(Account, { householdId })) {
      const times = {
        balanceUpdatedAt: account.balanceUpdatedAt.toISOString(),
        attentionIgnoredAt: account.attentionIgnoredAt?.toISOString() ?? null,
      };
      if (!needsBalanceCheck(times, now)) continue;
      // The day it began to need the check: once per such time, not once a day. Only a check that
      // became due in the last week is told, so the first run after an update and a member who
      // joins later do not get a pile of old ones; the app shows “Check balance” anyway.
      const dueAt = balanceCheckFrom(times);
      const dueOn = calendarDateIn(timeZone, dueAt);
      if (daysBetween(dueOn, today) > ATTENTION_DAYS) continue;
      drafts.push({
        kind: 'accountAttention',
        subjectId: account.id,
        // The key against repeats, and so always the day in one time zone: the same moment is
        // another day after the household changed its own, and would be told again.
        aboutDate: calendarDateIn(DEFAULT_TIME_ZONE, dueAt),
        params: {
          accountName: account.name,
          date: calendarDateIn(timeZone, account.balanceUpdatedAt),
        },
        target: { accountId: account.id },
      });
    }
    return drafts;
  }
}
