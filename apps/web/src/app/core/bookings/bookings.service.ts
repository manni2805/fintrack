import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  type BookingCreateRequest,
  type BookingInfo,
  type BookingWriteResponse,
  type GoalEvent,
  type GoalInfo,
  goalProgress,
} from '@fintrack/shared';
import { GoalsService, RECENT_BOOKINGS } from '../goals/goals.service';
import { HouseholdsService } from '../households/households.service';

/** The deposits and withdrawals of the savings goals (B03, B04). */
@Injectable({ providedIn: 'root' })
export class BookingsService {
  private readonly http = inject(HttpClient);
  private readonly households = inject(HouseholdsService);
  private readonly goals = inject(GoalsService);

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
    this.goals.follow(answer.goals);
    return answer.events.length > 0 ? answer : { ...answer, events: missedEvents(answer, before) };
  }
}

/**
 * What this booking did to its goal, as far as it is certain: only if the booking alone explains
 * the difference between the goal `before` and now. If others changed the goal meanwhile, nothing.
 */
function missedEvents({ booking, goals }: BookingWriteResponse, before: GoalInfo): GoalEvent[] {
  const now = goals.find(({ id }) => id === before.id);
  if (!now) return [];
  const event = (type: GoalEvent['type']): GoalEvent[] => [
    { type, goalId: now.id, cycleNo: now.cycleNo },
  ];
  if (booking.type === 'out') {
    const paidOut = before.repeatRule.type !== 'none' && booking.amountCents === before.savedCents;
    return paidOut && now.cycleNo === before.cycleNo + 1 ? event('cycleRestarted') : [];
  }
  const alone =
    now.cycleNo === before.cycleNo &&
    now.targetCents === before.targetCents &&
    now.savedCents === before.savedCents + booking.amountCents;
  return alone && !goalProgress(before).reached && goalProgress(now).reached
    ? event('goalReached')
    : [];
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
