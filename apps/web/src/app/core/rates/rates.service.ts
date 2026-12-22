import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  type GoalInfo,
  type RateCreateRequest,
  type RateInfo,
  type RateUpdateRequest,
  type RateWriteResponse,
  canPerform,
} from '@fintrack/shared';
import type { Observable } from 'rxjs';
import { reachedAlone } from '../goals/goal-events';
import { GoalsService } from '../goals/goals.service';
import { HouseholdList } from '../households/household-list';
import { HouseholdsService } from '../households/households.service';

/** `rates` with `saved` as it is now, in the order of the API: active first, then by creation. */
export function withRate(rates: readonly RateInfo[], saved: RateInfo): RateInfo[] {
  const order = ({ status, createdAt, id }: RateInfo) =>
    `${status === 'active' ? 0 : 1} ${createdAt} ${id}`;
  return [...rates.filter(({ id }) => id !== saved.id), saved].sort((a, b) =>
    order(a) < order(b) ? -1 : 1,
  );
}

/**
 * The savings rates of the active household for the filter of S08, and the changes of the rates of a
 * goal (B06, B07); `GoalsService.rates()` reads those of one goal. The list of goals follows every
 * change; the list of rates is read again when S08 opens.
 */
@Injectable({ providedIn: 'root' })
export class RatesService {
  private readonly http = inject(HttpClient);
  private readonly households = inject(HouseholdsService);
  private readonly goals = inject(GoalsService);
  private readonly records = new HouseholdList<RateInfo>({ path: 'rates', right: 'rates.read' });

  /** The rates of all goals, the active ones first; `null` until they are known. */
  readonly list = this.records.list;
  /** Why there is no list, or no newer one. */
  readonly error = this.records.error;
  /** Whether the user can see the rates. */
  readonly visible = this.records.visible;

  /** Reads the list of the active household, if the user may; a failure is in `error`. */
  load(): Promise<void> {
    return this.records.load();
  }

  /** Whether the user may add, edit and end the rates of this goal (ADR 0011: `rates.write`). */
  mayChange({ householdId, rates }: GoalInfo): boolean {
    const household = this.households.membershipIn(householdId);
    // Who was given a goal with its rates can see both.
    return (
      household !== null &&
      rates !== null &&
      canPerform({ ...household, shareGoals: true, shareRates: true }, 'rates.write')
    );
  }

  /**
   * B06. The same body can be sent again after a lost answer (ADR 0017). `before` is the goal as the
   * app knew it when it sent the body first, to work out the events that answer does not have.
   */
  create(before: GoalInfo, body: RateCreateRequest): Promise<RateWriteResponse> {
    const url = `/api/goals/${before.id}/rates`;
    return this.write(this.http.post<RateWriteResponse>(url, body), before, 0);
  }

  /** B07: only the fields to change; `rate` and `before` as the app knew them at the first try. */
  update(
    { id, bookedCents }: Pick<RateInfo, 'id' | 'bookedCents'>,
    changes: RateUpdateRequest,
    before: GoalInfo,
  ): Promise<RateWriteResponse> {
    const request = this.http.patch<RateWriteResponse>(`/api/rates/${id}`, changes);
    return this.write(request, before, bookedCents);
  }

  /** Ends a rate for good. It can be sent again: an ended rate is answered as it is. */
  async end(id: string): Promise<RateWriteResponse> {
    const request = this.http.post<RateWriteResponse>(`/api/rates/${id}/end`, null);
    const answer = await this.households.send(request);
    this.goals.follow(answer.goals);
    return answer;
  }

  private async write(
    request: Observable<RateWriteResponse>,
    before: GoalInfo,
    bookedBefore: number,
  ): Promise<RateWriteResponse> {
    const answer = await this.households.send(request);
    this.goals.follow(answer.goals);
    if (answer.events.length > 0) return answer;
    const savedCents = before.savedCents + answer.rate.bookedCents - bookedBefore;
    const now = answer.goals.find(({ id }) => id === before.id);
    return { ...answer, events: now ? reachedAlone(before, now, savedCents) : [] };
  }
}
