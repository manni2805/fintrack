import {
  type HouseholdMembership,
  OVERVIEW_GOALS_DUE,
  OVERVIEW_RECENT_BOOKINGS,
  canPerform,
  rateToday,
} from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { Account } from '../accounts/account.entity.js';
import { bookingDto } from '../bookings/booking-dto.js';
import { bookingQuery, namedBookings, newestFirst } from '../bookings/booking-query.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { centsTransformer } from '../database/cents.transformer.js';
import { goalDto } from '../goals/goals.service.js';
import { type SavedGoal, readSavedGoals } from '../goals/saved-goals.js';
import type { HouseholdContext } from '../households/access/household-access.js';
import type {
  OverviewBalanceDto,
  OverviewBookingDto,
  OverviewPaidInDto,
  OverviewResponseDto,
} from './dto/overview.dto.js';

/** A sum of the database, which is text; throws for one that a `number` cannot hold exactly. */
const sumOf = (row: { total: string } | undefined) => centsTransformer.from(row?.total ?? '0') ?? 0;

/** The total of all accounts and the age of the oldest balance (S01, S06). */
async function readBalance(
  manager: EntityManager,
  householdId: string,
): Promise<OverviewBalanceDto> {
  const row = await manager
    .getRepository(Account)
    .createQueryBuilder('account')
    .select('coalesce(sum(account.balanceCents), 0)', 'total')
    .addSelect('count(*)::int', 'count')
    .addSelect('min(account.balanceUpdatedAt)', 'oldest')
    .where('account.householdId = :householdId', { householdId })
    .getRawOne<{ total: string; count: number; oldest: Date | null }>();
  return {
    totalCents: sumOf(row),
    accountCount: row?.count ?? 0,
    oldestUpdatedAt: row?.oldest?.toISOString() ?? null,
  };
}

/** The deposits with a booking date in `month` (`YYYY-MM`), whatever cycle they belong to. */
async function readPaidIn(
  manager: EntityManager,
  householdId: string,
  month: string,
): Promise<OverviewPaidInDto> {
  const row = await bookingQuery(manager, householdId)
    .select('coalesce(sum(booking.amountCents), 0)', 'total')
    .andWhere(`booking.type = 'in'`)
    .andWhere('booking.bookingDate >= CAST(:firstDay AS date)')
    .andWhere(`booking.bookingDate < CAST(:firstDay AS date) + interval '1 month'`)
    .setParameter('firstDay', `${month}-01`)
    .getRawOne<{ total: string }>();
  return { month, totalCents: sumOf(row) };
}

/** The newest bookings; `goals` are all goals of the household, which have their names. */
async function readRecentBookings(
  manager: EntityManager,
  { householdId, membership }: HouseholdContext,
  goals: readonly SavedGoal[],
): Promise<OverviewBookingDto[]> {
  const names = new Map(goals.map(({ goal }) => [goal.id, goal.name]));
  const bookings = await namedBookings(
    newestFirst(bookingQuery(manager, householdId)).limit(OVERVIEW_RECENT_BOOKINGS),
  );
  return bookings.map((named) => {
    const goalName = names.get(named.booking.goalId);
    if (goalName === undefined) throw new Error('A booking without its goal');
    return { ...bookingDto(named, membership), goalName };
  });
}

/** The goals with the earliest due dates; `goals` are in this order, those without a date last. */
const goalsDue = (goals: readonly SavedGoal[], membership: HouseholdMembership) =>
  goals
    .filter(({ goal }) => goal.dueDate !== null)
    .slice(0, OVERVIEW_GOALS_DUE)
    .map((goal) => goalDto(goal, membership));

/**
 * The start page of a household in one answer (S01). It adds no rules of its own: rights, saved
 * amounts and deleted bookings are those of the other endpoints. Accounts and goals that the member
 * may not see are not even read.
 */
@Injectable()
export class OverviewService {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Reads every part from one snapshot of the database, so totals and lists fit each other: in
   * REPEATABLE READ all statements see what was committed when the first one ran. Reading takes no
   * row locks; no write waits for it, and it can never fail to serialise.
   */
  read(household: HouseholdContext): Promise<OverviewResponseDto> {
    return this.dataSource.transaction('REPEATABLE READ', (manager) =>
      this.readFrom(manager, household),
    );
  }

  private async readFrom(
    manager: EntityManager,
    household: HouseholdContext,
  ): Promise<OverviewResponseDto> {
    const { householdId, membership } = household;
    const balance = canPerform(membership, 'accounts.read')
      ? await readBalance(manager, householdId)
      : null;
    if (!canPerform(membership, 'goals.read')) {
      return { balance, saved: null, paidIn: null, goalsDue: null, recentBookings: null };
    }

    const goals = await readSavedGoals(manager, householdId);
    // The month of today in Europe/Berlin (ADR 0025).
    const month = rateToday(this.clock.now()).slice(0, 7);
    return {
      balance,
      saved: {
        totalCents: goals.reduce((total, { savedCents }) => total + savedCents, 0),
        goalCount: goals.length,
      },
      paidIn: await readPaidIn(manager, householdId, month),
      goalsDue: goalsDue(goals, membership),
      recentBookings: await readRecentBookings(manager, household, goals),
    };
  }
}
