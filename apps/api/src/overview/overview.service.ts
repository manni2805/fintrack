import {
  HOME_SECTIONS,
  type HomeSection,
  type HouseholdMembership,
  OVERVIEW_DEPOSIT_MONTHS,
  OVERVIEW_GOALS_DUE,
  OVERVIEW_RECENT_BOOKINGS,
  OVERVIEW_SAVED_MONTHS,
  canPerform,
  pageViews,
} from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { Account } from '../accounts/account.entity.js';
import { bookingDto } from '../bookings/booking-dto.js';
import { bookingQuery, namedBookings, newestFirst } from '../bookings/booking-query.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { centsTransformer } from '../database/cents.transformer.js';
import { goalDto } from '../goals/goals.service.js';
import { type SavedGoal, goalFacts, readGoalFacts, readSavedGoals } from '../goals/saved-goals.js';
import { readMonthlyRates } from '../rates/monthly-rates.js';
import type { HouseholdContext } from '../households/access/household-access.js';
import { householdToday } from '../households/household-day.js';
import type {
  OverviewBalanceDto,
  OverviewBookingDto,
  OverviewPaidInDto,
  OverviewRatesDto,
  OverviewResponseDto,
} from './dto/overview.dto.js';
import { depositsPerMonth, readMonthSums, savedOverTime } from './month-sums.js';
import { lastMonths } from './months.js';

/** A sum of the database, which is text; throws for one that a `number` cannot hold exactly. */
const sumOf = (row: { total: string } | undefined) => centsTransformer.from(row?.total ?? '0') ?? 0;

/** The sections of the overview that the user has switched on (B23), in the order of the page. */
async function readSections(
  manager: EntityManager,
  { userId, householdId }: HouseholdContext,
): Promise<HomeSection[]> {
  const [row] = (await manager.query(
    'SELECT page_views -> $2::text AS views FROM user_preferences WHERE user_id = $1',
    [userId, householdId],
  )) as { views: unknown }[];
  const { home } = pageViews(row?.views);
  return HOME_SECTIONS.filter((section) => home[section]);
}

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

const countAccounts = (manager: EntityManager, householdId: string): Promise<number> =>
  manager.getRepository(Account).countBy({ householdId });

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

/** What the active savings rates of these goals, which are all of the household, put aside a month. */
async function readRatesPerMonth(
  manager: EntityManager,
  householdId: string,
  goals: readonly SavedGoal[],
): Promise<OverviewRatesDto> {
  const { totalCents, byGoal } = await readMonthlyRates(manager, householdId);
  return {
    totalCents,
    goals: goals.flatMap(({ goal: { id, name } }) => {
      const monthlyCents = byGoal.get(id);
      return monthlyCents === undefined ? [] : [{ goalId: id, goalName: name, monthlyCents }];
    }),
  };
}

/** What is saved in the current cycles of these goals. */
const savedInAll = (goals: readonly SavedGoal[]) =>
  goals.reduce((total, { savedCents }) => total + savedCents, 0);

/** The goals with the earliest due dates; `goals` are in this order, those without a date last. */
const goalsDue = (goals: readonly SavedGoal[], membership: HouseholdMembership) =>
  goals
    .filter(({ goal }) => goal.dueDate !== null)
    .slice(0, OVERVIEW_GOALS_DUE)
    .map((goal) => goalDto(goal, membership));

/**
 * The start page of a household in one answer (S01). It adds no rules of its own: rights, saved
 * amounts and deleted bookings are those of the other endpoints. What the member may not see is not
 * even read; of what they have switched off only the `facts` are, unless a visible part has them.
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
    const answer: OverviewResponseDto = {
      sections: null,
      facts: { accountCount: null, goalCount: null, hasSavings: null },
      balance: null,
      saved: null,
      paidIn: null,
      goalsDue: null,
      recentBookings: null,
      depositsPerMonth: null,
      savedOverTime: null,
      ratesPerMonth: null,
    };
    const seesAccounts = canPerform(membership, 'accounts.read');
    const seesGoals = canPerform(membership, 'goals.read');
    if (!seesAccounts && !seesGoals) return answer;

    const sections = await readSections(manager, household);
    answer.sections = sections;
    const shows = (...some: HomeSection[]) => some.some((section) => sections.includes(section));
    if (seesAccounts) {
      if (shows('keyFigures')) answer.balance = await readBalance(manager, householdId);
      answer.facts.accountCount =
        answer.balance?.accountCount ?? (await countAccounts(manager, householdId));
    }
    if (!seesGoals) return answer;

    const showsRates = shows('ratesPerMonth') && canPerform(membership, 'rates.read');
    const showsGoals = shows('keyFigures', 'goalsDue', 'recentBookings', 'savedOverTime');
    const readsGoals = showsGoals || showsRates;
    const goals = readsGoals ? await readSavedGoals(manager, householdId) : [];
    Object.assign(
      answer.facts,
      readsGoals ? goalFacts(goals) : await readGoalFacts(manager, householdId),
    );
    // The month of today in the household (ADR 0031).
    const month = (await householdToday(manager, householdId, this.clock.now())).slice(0, 7);
    if (shows('keyFigures')) {
      answer.saved = { totalCents: savedInAll(goals), goalCount: goals.length };
      answer.paidIn = await readPaidIn(manager, householdId, month);
    }
    if (shows('goalsDue')) answer.goalsDue = goalsDue(goals, membership);
    if (shows('recentBookings')) {
      answer.recentBookings = await readRecentBookings(manager, household, goals);
    }
    if (shows('depositsPerMonth', 'savedOverTime')) {
      const months = lastMonths(month, OVERVIEW_SAVED_MONTHS);
      const depositMonths = months.slice(-OVERVIEW_DEPOSIT_MONTHS);
      const read = shows('savedOverTime') ? months : depositMonths;
      const sums = await readMonthSums(manager, householdId, read[0] ?? month);
      if (shows('depositsPerMonth')) {
        answer.depositsPerMonth = depositsPerMonth(sums, depositMonths);
      }
      if (shows('savedOverTime')) {
        answer.savedOverTime = savedOverTime(sums, months, savedInAll(goals));
      }
    }
    if (showsRates) answer.ratesPerMonth = await readRatesPerMonth(manager, householdId, goals);
    return answer;
  }
}
