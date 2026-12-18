import {
  BOOKING_RESTORE_MINUTES,
  type BookingCreateRequest,
  type BookingUpdateRequest,
  CYCLE_NEEDS_GOAL,
  ErrorCode,
  type HouseholdMembership,
  RATE_DATE_TAKEN,
  canPerform,
} from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, In } from 'typeorm';
import { Account } from '../accounts/account.entity.js';
import { assertClientId } from '../common/client-id.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { violatedUniqueConstraint } from '../database/unique-violation.js';
import { Goal } from '../goals/goal.entity.js';
import { goalDto } from '../goals/goals.service.js';
import { readSavedGoal } from '../goals/saved-goals.js';
import {
  HouseholdAccess,
  type HouseholdContext,
  householdNotFound,
} from '../households/access/household-access.js';
import { RecordAccess, type RecordContext } from '../households/access/record-access.js';
import { ApiException, fieldError } from '../http/api-exception.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { Rate } from '../rates/rate.entity.js';
import { bookingDto } from './booking-dto.js';
import {
  BookingLedger,
  type BookingValues,
  type LedgerResult,
  assertNotInFuture,
} from './booking-ledger.js';
import { bookingQuery, namedBookings, newestFirst, readNamedBooking } from './booking-query.js';
import { Booking } from './booking.entity.js';
import type { BookingDto, BookingListQueryDto, BookingPageDto } from './dto/booking.dto.js';
import type { BookingDeleteResponseDto, BookingWriteResponseDto } from './dto/booking-write.dto.js';
import type { GoalCycleDto } from './dto/goal-cycle.dto.js';

const idConflict = () => new ApiException(409, ErrorCode.ID_CONFLICT);

/** What a write that broke a unique rule means. */
function bookingWriteError(error: unknown): unknown {
  switch (violatedUniqueConstraint(error)) {
    // The id exists in another household; inside this one the service has looked already.
    case 'pk_booking':
      return idConflict();
    // A booking of a rate moved onto another date of the rate that has one.
    case 'uq_booking_rate_id_booking_date':
      return fieldError('bookingDate', RATE_DATE_TAKEN);
    default:
      return error;
  }
}

/**
 * Whether a request repeats the one that created the booking: the same user sends the values that
 * are stored (ADR 0017). A deleted booking is not repeated: its id is taken.
 */
function isRepeated(stored: Booking, values: BookingValues, userId: string): boolean {
  const { goalId, type, amountCents, bookingDate, note } = stored;
  const same: BookingValues = { goalId, type, amountCents, bookingDate, note };
  return (
    stored.deletedAt === null &&
    stored.createdBy === userId &&
    (Object.keys(same) as (keyof BookingValues)[]).every((field) => same[field] === values[field])
  );
}

/** The values once each, in lower case as stored. */
const distinct = (ids: readonly string[] = []) => [...new Set(ids.map((id) => id.toLowerCase()))];

/**
 * The deposits and withdrawals of the savings goals (S04, S05, S08, B03, B04, B05). Deleted bookings
 * are invisible, also before they are purged. Every write checks the membership again under the
 * lock of the household row (ADR 0011) and leaves the rules of the saved amount and the cycles to
 * the ledger. Bookings are not in the audit log, which is for security events.
 */
@Injectable()
export class BookingsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: HouseholdAccess,
    private readonly records: RecordAccess,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * One page of bookings, newest booking date first, then the newest booking. The filters combine
   * with AND; the values of one filter with OR.
   */
  async list(
    { householdId, membership }: HouseholdContext,
    filter: BookingListQueryDto,
  ): Promise<BookingPageDto> {
    const goalIds = distinct(filter.goalId);
    const accountIds = distinct(filter.accountId);
    const rateIds = distinct(filter.rateId);
    if (filter.cycleNo !== undefined && goalIds.length !== 1) {
      throw fieldError('cycleNo', CYCLE_NEEDS_GOAL);
    }
    const manager = this.dataSource.manager;
    // A filter value that the user cannot use is like a missing page: 404, as for a path.
    if ((await manager.countBy(Goal, { householdId, id: In(goalIds) })) !== goalIds.length) {
      throw householdNotFound();
    }
    if (accountIds.length > 0) {
      const known =
        canPerform(membership, 'accounts.read') &&
        (await manager.countBy(Account, { householdId, id: In(accountIds) })) === accountIds.length;
      if (!known) throw householdNotFound();
    }
    if (rateIds.length > 0) {
      const known =
        canPerform(membership, 'rates.read') &&
        (await manager.countBy(Rate, { householdId, id: In(rateIds) })) === rateIds.length;
      if (!known) throw householdNotFound();
    }

    const query = bookingQuery(manager, householdId);
    if (filter.year !== undefined) {
      query.andWhere('extract(year FROM booking.bookingDate) IN (:...years)', {
        years: filter.year,
      });
    }
    if (filter.month !== undefined) {
      query.andWhere('extract(month FROM booking.bookingDate) IN (:...months)', {
        months: filter.month,
      });
    }
    if (goalIds.length > 0) query.andWhere('booking.goalId IN (:...goalIds)', { goalIds });
    if (accountIds.length > 0) {
      query.andWhere(
        `booking.goalId IN (SELECT g.id FROM goal g
                             WHERE g.household_id = :householdId AND g.account_id IN (:...accountIds))`,
        { accountIds },
      );
    }
    if (rateIds.length > 0) query.andWhere('booking.rateId IN (:...rateIds)', { rateIds });
    if (filter.type !== undefined) query.andWhere('booking.type = :type', { type: filter.type });
    if (filter.cycleNo !== undefined) {
      query.andWhere('booking.cycleNo = :cycleNo', { cycleNo: filter.cycleNo });
    }

    const page = filter.page ?? 1;
    const pageSize = filter.pageSize ?? 10;
    const total = await query.clone().getCount();
    const items = await namedBookings(
      newestFirst(query)
        .offset((page - 1) * pageSize)
        .limit(pageSize),
    );
    return { items: items.map((item) => bookingDto(item, membership)), total, page, pageSize };
  }

  /** The years in which the household has bookings, newest first, for the filter of S08. */
  async years({ householdId }: HouseholdContext): Promise<number[]> {
    const rows = await bookingQuery(this.dataSource.manager, householdId)
      .select('extract(year FROM booking.bookingDate)::int', 'year')
      .distinct(true)
      .orderBy('year', 'DESC')
      .getRawMany<{ year: number }>();
    return rows.map(({ year }) => year);
  }

  /** The completed cycles of a goal, newest first, with the number of their bookings. */
  async cycles({ householdId, recordId }: RecordContext): Promise<GoalCycleDto[]> {
    const rows = (await this.dataSource.query(
      `SELECT c.cycle_no, c.due_date::text, c.paid_out_cents::text, c.ended_on::text,
              (SELECT count(*)::int FROM booking b
                WHERE b.household_id = c.household_id AND b.goal_id = c.goal_id
                  AND b.cycle_no = c.cycle_no AND b.deleted_at IS NULL) AS booking_count
         FROM goal_cycle c
        WHERE c.household_id = $1 AND c.goal_id = $2
        ORDER BY c.cycle_no DESC`,
      [householdId, recordId],
    )) as {
      cycle_no: number;
      due_date: string | null;
      paid_out_cents: string;
      ended_on: string;
      booking_count: number;
    }[];
    return rows.map((row) => ({
      cycleNo: row.cycle_no,
      dueDate: row.due_date,
      paidOutCents: Number(row.paid_out_cents),
      endedOn: row.ended_on,
      bookingCount: row.booking_count,
    }));
  }

  /** One booking; 404 if it was deleted since the guard found it. */
  async read({ householdId, recordId, membership }: RecordContext): Promise<BookingDto> {
    const booking = await readNamedBooking(this.dataSource.manager, householdId, recordId);
    if (booking === undefined) throw householdNotFound();
    return bookingDto(booking, membership);
  }

  /**
   * Creates a booking in the current cycle of its goal (B03, B04). A repeated request finds its
   * booking and changes nothing (`created: false`); any other use of a known id is refused, also the
   * id of a deleted booking (ADR 0017).
   */
  async create(
    { householdId, userId }: HouseholdContext,
    request: BookingCreateRequest,
  ): Promise<{ response: BookingWriteResponseDto; created: boolean }> {
    const now = this.clock.now();
    assertClientId(request.id, now);
    assertNotInFuture(request.bookingDate, now);
    const id = request.id.toLowerCase();
    const values: BookingValues = {
      goalId: request.goalId.toLowerCase(),
      type: request.type,
      amountCents: request.amountCents,
      bookingDate: request.bookingDate,
      note: request.note ?? null,
    };
    try {
      return await this.dataSource.transaction(async (manager) => {
        const household = await this.access.require(userId, householdId, 'goals.write', manager, {
          lock: true,
        });
        const stored = await manager.findOneBy(Booking, { householdId, id });
        if (stored !== null) {
          if (!isRepeated(stored, values, userId)) throw idConflict();
          const goal = await readSavedGoal(manager, householdId, stored.goalId);
          const booking = await this.named(manager, stored, household.membership);
          return {
            response: { booking, goals: [goalDto(goal, household.membership)], events: [] },
            created: false,
          };
        }
        const result = await BookingLedger.apply(manager, {
          kind: 'create',
          booking: {
            ...values,
            id,
            householdId,
            createdBy: userId,
            createdAt: now,
            editedAt: null,
            deletedAt: null,
            source: 'manual',
            rateId: null,
          },
        });
        await this.notifications.goalsReached(manager, householdId, result.events, userId);
        return {
          response: await this.response(manager, result, household.membership),
          created: true,
        };
      });
    } catch (error) {
      throw bookingWriteError(error);
    }
  }

  /**
   * Edits a booking (B05); only the fields sent change. A booking of a completed cycle keeps its
   * amount and type.
   */
  async update(
    record: RecordContext,
    request: BookingUpdateRequest,
  ): Promise<BookingWriteResponseDto> {
    const now = this.clock.now();
    if (request.bookingDate !== undefined) assertNotInFuture(request.bookingDate, now);
    try {
      return await this.write(record, request, now);
    } catch (error) {
      throw bookingWriteError(error);
    }
  }

  private write(
    record: RecordContext,
    request: BookingUpdateRequest,
    now: Date,
  ): Promise<BookingWriteResponseDto> {
    return this.dataSource.transaction(async (manager) => {
      const household = await this.records.requireLocked(record, 'goals.write', manager);
      const booking = await manager.findOneByOrFail(Booking, {
        householdId: record.householdId,
        id: record.recordId,
      });
      const values: BookingValues = {
        goalId: request.goalId?.toLowerCase() ?? booking.goalId,
        type: request.type ?? booking.type,
        amountCents: request.amountCents ?? booking.amountCents,
        bookingDate: request.bookingDate ?? booking.bookingDate,
        // Null removes the note.
        note: request.note === undefined ? booking.note : request.note,
      };
      const result = await BookingLedger.apply(manager, {
        kind: 'update',
        booking,
        values,
        at: now,
      });
      await this.notifications.goalsReached(
        manager,
        record.householdId,
        result.events,
        record.userId,
      );
      return this.response(manager, result, household.membership);
    });
  }

  /**
   * Deletes a booking (S05): it is gone at once and can be restored for some minutes. Deleting the
   * payout of the cycle just before an empty one reopens that cycle.
   */
  async delete(record: RecordContext): Promise<BookingDeleteResponseDto> {
    const at = this.clock.now();
    return this.dataSource.transaction(async (manager) => {
      const household = await this.records.requireLocked(record, 'goals.write', manager);
      const booking = await manager.findOneByOrFail(Booking, {
        householdId: record.householdId,
        id: record.recordId,
      });
      const { goals, events } = await BookingLedger.apply(manager, {
        kind: 'delete',
        booking,
        at,
      });
      return { goals: goals.map((goal) => goalDto(goal, household.membership)), events };
    });
  }

  /**
   * Brings a deleted booking back into its cycle (S05) within the undo window, for everybody who may
   * edit the goals. A booking that is not deleted is answered as it is.
   */
  async restore(record: RecordContext): Promise<BookingWriteResponseDto> {
    const now = this.clock.now();
    return this.dataSource.transaction(async (manager) => {
      const household = await this.records.requireLocked(record, 'goals.write', manager);
      const booking = await manager.findOneByOrFail(Booking, {
        householdId: record.householdId,
        id: record.recordId,
      });
      if (booking.deletedAt === null) {
        const goal = await readSavedGoal(manager, record.householdId, booking.goalId);
        return this.response(manager, { booking, goals: [goal], events: [] }, household.membership);
      }
      if (now.getTime() - booking.deletedAt.getTime() > BOOKING_RESTORE_MINUTES * 60_000) {
        throw new ApiException(409, ErrorCode.RESTORE_WINDOW_ENDED, {
          minutes: BOOKING_RESTORE_MINUTES,
        });
      }
      const result = await BookingLedger.apply(manager, { kind: 'restore', booking });
      return this.response(manager, result, household.membership);
    });
  }

  /** The answer to a write: the booking with the name of who made it, the goals and the events. */
  private async response(
    manager: EntityManager,
    { booking, goals, events }: LedgerResult,
    membership: HouseholdMembership,
  ): Promise<BookingWriteResponseDto> {
    return {
      booking: await this.named(manager, booking, membership),
      goals: goals.map((goal) => goalDto(goal, membership)),
      events,
    };
  }

  private async named(
    manager: EntityManager,
    booking: Booking,
    membership: HouseholdMembership,
  ): Promise<BookingDto> {
    const [user] = (await manager.query('SELECT name FROM app_user WHERE id = $1', [
      booking.createdBy,
    ])) as { name: string }[];
    return bookingDto({ booking, createdByName: user?.name ?? null }, membership);
  }
}
