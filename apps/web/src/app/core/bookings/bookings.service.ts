import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  type BookingCreateRequest,
  type BookingDeleteResponse,
  type BookingInfo,
  type BookingPage,
  type BookingType,
  type BookingUpdateRequest,
  type BookingWriteResponse,
  type GoalEvent,
  type GoalInfo,
  goalProgress,
} from '@fintrack/shared';
import { type Observable, Subject } from 'rxjs';
import { GoalsService, RECENT_BOOKINGS } from '../goals/goals.service';
import { HouseholdsService } from '../households/households.service';
import { signedCents } from './balance';

/** The most entries the API answers at once. */
const MAX_PAGE_SIZE = 100;

/**
 * Which bookings a list shows, with the names of the API: a booking matches one of the values of every
 * filter that is there. The API answers 404 to an account or a goal it does not know, and `cycleNo`
 * needs exactly one goal.
 */
export interface BookingFilter {
  year?: readonly number[];
  month?: readonly number[];
  accountId?: readonly string[];
  goalId?: readonly string[];
  cycleNo?: number;
  type?: BookingType;
}

/** The deposits and withdrawals of the savings goals (S04, S05, S08, B03, B04, B05). */
@Injectable({ providedIn: 'root' })
export class BookingsService {
  private readonly http = inject(HttpClient);
  private readonly households = inject(HouseholdsService);
  private readonly goals = inject(GoalsService);
  private readonly restoredSubject = new Subject<BookingWriteResponse>();
  /** A deleted booking is back, on whatever page the user is by then: an open page that shows it reads again. */
  readonly restored: Observable<BookingWriteResponse> = this.restoredSubject.asObservable();

  /** One page of the bookings of a household, the newest first. */
  list(
    householdId: string,
    filter: BookingFilter,
    { page, pageSize }: { page: number; pageSize: number },
  ): Promise<BookingPage> {
    return this.households.send(
      this.http.get<BookingPage>(`/api/households/${householdId}/bookings`, {
        params: { ...filter, page, pageSize },
      }),
    );
  }

  /**
   * The first `count` bookings, read in parts only when the API does not answer so many at once. What
   * was booked between two parts moves the others on, so an entry can come twice; it is kept once.
   */
  async first(
    householdId: string,
    filter: BookingFilter,
    count: number,
  ): Promise<Pick<BookingPage, 'items' | 'total'>> {
    const pageSize = Math.min(count, MAX_PAGE_SIZE);
    const found = new Map<string, BookingInfo>();
    let total = 0;
    for (let page = 1; (page - 1) * pageSize < count; page++) {
      const part = await this.list(householdId, filter, { page, pageSize });
      for (const booking of part.items) found.set(booking.id, booking);
      total = part.total;
      if (page * pageSize >= total) break;
    }
    return { items: [...found.values()].slice(0, count), total };
  }

  /** The years that have bookings, the newest first. */
  years(householdId: string): Promise<number[]> {
    return this.households.send(
      this.http.get<number[]>(`/api/households/${householdId}/bookings/years`),
    );
  }

  /** S05. The id comes from the address bar, so it must not reach another path. */
  get(id: string): Promise<BookingInfo> {
    return this.households.send(
      this.http.get<BookingInfo>(`/api/bookings/${encodeURIComponent(id)}`),
    );
  }

  /**
   * Books a deposit or withdrawal; the list of goals follows the answer. The same body can be sent
   * again after a lost answer (ADR 0017). That answer has no events, so `before`, the goal as the app
   * knew it when it sent the body first, is used to work them out.
   */
  async create(
    householdId: string,
    body: BookingCreateRequest,
    before: GoalInfo,
  ): Promise<BookingWriteResponse> {
    const answer = await this.households.send(
      this.http.post<BookingWriteResponse>(`/api/households/${householdId}/bookings`, body),
    );
    return this.follow(answer, null, [before]);
  }

  /**
   * B05: only the fields to change. `before` are the goals the booking was in and is in now, as the
   * app knew them when it sent the change first; as in `create()`, for the events of a lost answer.
   */
  async update(
    booking: BookingInfo,
    changes: BookingUpdateRequest,
    before: readonly GoalInfo[],
  ): Promise<BookingWriteResponse> {
    const answer = await this.households.send(
      this.http.patch<BookingWriteResponse>(`/api/bookings/${booking.id}`, changes),
    );
    return this.follow(answer, booking, before);
  }

  /** Deletes a booking; `restore()` brings it back for `BOOKING_RESTORE_MINUTES`. */
  async remove(id: string): Promise<BookingDeleteResponse> {
    const answer = await this.households.send(
      this.http.delete<BookingDeleteResponse>(`/api/bookings/${id}`),
    );
    this.goals.follow(answer.goals);
    return answer;
  }

  /** “Undo”. It can be sent again: a booking that is not deleted is answered as it is. */
  async restore(id: string): Promise<BookingWriteResponse> {
    const answer = await this.households.send(
      this.http.post<BookingWriteResponse>(`/api/bookings/${id}/restore`, null),
    );
    this.goals.follow(answer.goals);
    this.restoredSubject.next(answer);
    return answer;
  }

  private follow(
    answer: BookingWriteResponse,
    removed: BookingInfo | null,
    before: readonly GoalInfo[],
  ): BookingWriteResponse {
    this.goals.follow(answer.goals);
    if (answer.events.length > 0) return answer;
    return { ...answer, events: missedEvents(answer, removed, before) };
  }
}

/**
 * What a write did to its goals, as far as it is certain: only if the write alone – `removed` out,
 * the booking in – explains the difference between a goal `before` and now. If others changed the
 * goal meanwhile, nothing.
 */
function missedEvents(
  { booking, goals }: BookingWriteResponse,
  removed: BookingInfo | null,
  before: readonly GoalInfo[],
): GoalEvent[] {
  return goals.flatMap((now) => {
    const was = before.find(({ id }) => id === now.id);
    if (!was) return [];
    const part = (one: BookingInfo | null) => (one?.goalId === now.id ? signedCents(one) : 0);
    const savedCents = was.savedCents - part(removed) + part(booking);
    const event = (type: GoalEvent['type']): GoalEvent[] => [
      { type, goalId: now.id, cycleNo: now.cycleNo },
    ];
    if (now.cycleNo === was.cycleNo + 1) {
      const paidOut =
        booking.goalId === now.id &&
        booking.type === 'out' &&
        was.repeatRule.type !== 'none' &&
        was.savedCents > 0 &&
        savedCents === 0;
      return paidOut ? event('cycleRestarted') : [];
    }
    const alone =
      now.cycleNo === was.cycleNo &&
      now.targetCents === was.targetCents &&
      now.savedCents === savedCents;
    return alone && !goalProgress(was).reached && goalProgress(now).reached
      ? event('goalReached')
      : [];
  });
}

/**
 * The bookings that S03 shows after `added`: the newest of the current cycle of `goal`, in the order
 * of the API – by date, then by when they were made.
 */
export function newestBookings(
  shown: readonly BookingInfo[],
  added: BookingInfo,
  goal: GoalInfo,
): BookingInfo[] {
  const order = ({ bookingDate, createdAt, id }: BookingInfo) =>
    `${bookingDate} ${createdAt} ${id}`;
  return [added, ...shown.filter(({ id }) => id !== added.id)]
    .filter(({ cycleNo }) => cycleNo === goal.cycleNo)
    .sort((a, b) => (order(a) < order(b) ? 1 : -1))
    .slice(0, RECENT_BOOKINGS);
}
