import { isDeepStrictEqual } from 'node:util';
import {
  DATE_IN_PAST,
  END_BEFORE_START,
  ErrorCode,
  type GoalEvent,
  type HouseholdAction,
  RATES_PER_GOAL,
  type RateCreateRequest,
  type RateUpdateRequest,
  COUNT_BELOW_EXECUTED,
} from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { assertClientId } from '../common/client-id.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { violatedUniqueConstraint } from '../database/unique-violation.js';
import { goalDto } from '../goals/goals.service.js';
import { readSavedGoal } from '../goals/saved-goals.js';
import type { HouseholdContext } from '../households/access/household-access.js';
import { RecordAccess, type RecordContext } from '../households/access/record-access.js';
import { householdToday } from '../households/household-day.js';
import { ApiException, fieldError } from '../http/api-exception.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  type RateDto,
  type RateWriteResponseDto,
  plainEndRule,
  plainRhythm,
} from './dto/rate.dto.js';
import { bookDueDates } from './rate-booking.js';
import { rateDto, readRate, readRates } from './rate-query.js';
import { Rate } from './rate.entity.js';

/** A write of a rate answers its goal, so the goal must be visible as well (ADR 0011). */
const WRITE: [HouseholdAction, HouseholdAction] = ['goals.read', 'rates.write'];

const idConflict = () => new ApiException(409, ErrorCode.ID_CONFLICT);

/** The values of a rate that the user chooses. */
type RateValues = Pick<Rate, 'amountCents' | 'rhythm' | 'startDate' | 'endRule'>;

/** Whether a request repeats the one that created the rate: the same user, goal and values. */
function isRepeated(stored: Rate, goalId: string, values: RateValues, userId: string): boolean {
  const { amountCents, rhythm, startDate, endRule } = stored;
  return (
    stored.goalId === goalId &&
    stored.createdBy === userId &&
    isDeepStrictEqual({ amountCents, rhythm, startDate, endRule }, values)
  );
}

/**
 * The dates of a rate (ADR 0025): a new start date is today or later in the household, and an end
 * date is not before the start date. An edit may keep a start date in the past.
 */
function assertDates({ startDate, endRule }: RateValues, today: string, newStart = true): void {
  if (newStart && startDate < today) throw fieldError('startDate', DATE_IN_PAST);
  if (endRule.type === 'date' && endRule.date < startDate) {
    throw fieldError('endRule.date', END_BEFORE_START);
  }
}

/**
 * The savings rates of the goals (S03, S08, B06, B07). The guards have resolved the membership; every
 * write checks it again under the lock of the household row. The rates need `rates.read` or
 * `rates.write` and the goal visible (ADR 0011). Rates are not in the audit log, which is for
 * security events.
 */
@Injectable()
export class RatesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly records: RecordAccess,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly notifications: NotificationsService,
  ) {}

  /** The rates of a goal: the active ones first, then the ended ones, each by when they were made. */
  async list({ householdId, recordId }: RecordContext): Promise<RateDto[]> {
    const rates = await readRates(this.dataSource.manager, householdId, { goalId: recordId });
    return rates.map(rateDto);
  }

  /** The rates of every goal of the household (S08), in the same order. */
  async listAll({ householdId }: HouseholdContext): Promise<RateDto[]> {
    return (await readRates(this.dataSource.manager, householdId, 'all')).map(rateDto);
  }

  /**
   * Creates a rate of the goal (B06) and books at once what is due today. A repeated request finds
   * its rate and changes nothing (`created: false`), also on a later day; any other use of a known id
   * is refused (ADR 0017).
   */
  async create(
    goal: RecordContext,
    request: RateCreateRequest,
  ): Promise<{ response: RateWriteResponseDto; created: boolean }> {
    const now = this.clock.now();
    assertClientId(request.id, now);
    const values: RateValues = {
      amountCents: request.amountCents,
      rhythm: plainRhythm(request.rhythm),
      startDate: request.startDate,
      endRule: plainEndRule(request.endRule ?? { type: 'never' }),
    };
    const id = request.id.toLowerCase();
    try {
      return await this.dataSource.transaction(async (manager) => {
        const household = await this.records.requireLocked(goal, WRITE, manager);
        const { householdId, recordId: goalId, userId } = household;
        const stored = await manager.findOneBy(Rate, { householdId, id });
        if (stored !== null) {
          if (!isRepeated(stored, goalId, values, userId)) throw idConflict();
          return { response: await this.answer(manager, household, stored, []), created: false };
        }
        const today = await householdToday(manager, householdId, now);
        assertDates(values, today);
        const active = await manager.countBy(Rate, { householdId, goalId, status: 'active' });
        if (active >= RATES_PER_GOAL) {
          throw new ApiException(409, ErrorCode.RATE_LIMIT_REACHED, { limit: RATES_PER_GOAL });
        }
        const rate: Rate = {
          ...values,
          id,
          householdId,
          goalId,
          executedCount: 0,
          lastRunOn: null,
          status: 'active',
          endedAt: null,
          createdBy: userId,
          createdAt: now,
        };
        await manager.insert(Rate, rate);
        const run = await bookDueDates(manager, rate, { today, now });
        await this.notifications.goalsReached(manager, householdId, run.events, userId);
        return {
          response: await this.answer(manager, household, run.rate, run.events),
          created: true,
        };
      });
    } catch (error) {
      // The id exists in another household; inside this one the service has looked already.
      throw violatedUniqueConstraint(error) === 'pk_rate' ? idConflict() : error;
    }
  }

  /**
   * Edits a rate (B07): amount, rhythm, start date and end rule. The bookings made so far stay, also
   * their amount, and so do `executedCount` and the last run: a past date is never booked again.
   * What is due up to today under the new values is booked at once; an end rule that is met now
   * ends the rate. An ended rate cannot be edited.
   */
  async update(record: RecordContext, request: RateUpdateRequest): Promise<RateWriteResponseDto> {
    const now = this.clock.now();
    return this.dataSource.transaction(async (manager) => {
      const household = await this.records.requireLocked(record, WRITE, manager);
      const { householdId, recordId: id } = household;
      const stored = await manager.findOneByOrFail(Rate, { householdId, id });
      if (stored.status === 'ended') throw new ApiException(409, ErrorCode.RATE_ENDED);
      const values: RateValues = {
        amountCents: request.amountCents ?? stored.amountCents,
        rhythm: request.rhythm === undefined ? stored.rhythm : plainRhythm(request.rhythm),
        startDate: request.startDate ?? stored.startDate,
        endRule: request.endRule === undefined ? stored.endRule : plainEndRule(request.endRule),
      };
      const today = await householdToday(manager, householdId, now);
      assertDates(values, today, values.startDate !== stored.startDate);
      const { endRule } = values;
      if (endRule.type === 'count' && endRule.count < stored.executedCount) {
        throw fieldError('endRule.count', COUNT_BELOW_EXECUTED, {
          executedCount: stored.executedCount,
        });
      }
      await manager.update(Rate, { householdId, id }, values);
      const run = await bookDueDates(manager, { ...stored, ...values }, { today, now });
      await this.notifications.goalsReached(manager, householdId, run.events, household.userId);
      return this.answer(manager, household, run.rate, run.events);
    });
  }

  /**
   * Ends a rate (B07) today in the household: it books nothing more, its bookings stay. An ended rate
   * is answered as it is.
   */
  async end(record: RecordContext): Promise<RateWriteResponseDto> {
    const now = this.clock.now();
    return this.dataSource.transaction(async (manager) => {
      const household = await this.records.requireLocked(record, WRITE, manager);
      const { householdId, recordId: id } = household;
      const rate = await manager.findOneByOrFail(Rate, { householdId, id });
      if (rate.status === 'active') {
        const today = await householdToday(manager, householdId, now);
        Object.assign(rate, { status: 'ended', endedAt: today });
        await manager.update(
          Rate,
          { householdId, id },
          { status: rate.status, endedAt: rate.endedAt },
        );
      }
      return this.answer(manager, household, rate, []);
    });
  }

  /** The answer of a write: the rate and its goal as they are now, and what the deposits did. */
  private async answer(
    manager: EntityManager,
    { householdId, membership }: RecordContext,
    rate: Rate,
    events: GoalEvent[],
  ): Promise<RateWriteResponseDto> {
    const saved = await readSavedGoal(manager, householdId, rate.goalId);
    return {
      rate: rateDto(await readRate(manager, householdId, rate.id)),
      goals: [goalDto(saved, membership)],
      events,
    };
  }
}
