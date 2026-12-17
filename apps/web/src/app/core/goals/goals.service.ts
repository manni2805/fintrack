import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject } from '@angular/core';
import {
  type BookingInfo,
  type BookingPage,
  type GoalCreateRequest,
  type GoalCycleInfo,
  type GoalInfo,
  type GoalUpdateRequest,
  type RateInfo,
  canPerform,
} from '@fintrack/shared';
import { HouseholdList, visibleOrNull } from '../households/household-list';
import { HouseholdsService } from '../households/households.service';

/** S03 shows this many bookings. */
export const RECENT_BOOKINGS = 5;

/** As the API sorts: by due date, goals without one last, then by name without regard to case. */
function byDueDate(a: GoalInfo, b: GoalInfo): number {
  if (a.dueDate !== b.dueDate) {
    // ISO dates sort as text.
    return a.dueDate !== null && (b.dueDate === null || a.dueDate < b.dueDate) ? -1 : 1;
  }
  return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
}

/**
 * The savings goals of the active household (S02, S03, B01, B02). The pages read them when they
 * open; every change goes through here, so the list follows at once.
 */
@Injectable({ providedIn: 'root' })
export class GoalsService {
  private readonly http = inject(HttpClient);
  private readonly households = inject(HouseholdsService);
  private readonly records = new HouseholdList<GoalInfo>({
    path: 'goals',
    right: 'goals.read',
    compare: byDueDate,
  });

  /** Whether the rights of the session include the goals. */
  readonly allowed = this.records.allowed;
  /** The goals by due date, those without one last, then by name; `null` until they are known. */
  readonly list = this.records.list;
  /** Why there is no list, or no newer one. */
  readonly error = this.records.error;
  /** Whether the user has the area: the tab of the shell. */
  readonly visible = this.records.visible;
  /** A goal needs an account, so creating one also needs the right to see them (ADR 0011). */
  readonly mayCreate = computed(
    () =>
      this.visible() && this.households.can('goals.write') && this.households.can('accounts.read'),
  );

  /** Whether the user may edit and delete this goal. Who was given a goal can see it. */
  mayChange({ householdId }: GoalInfo): boolean {
    const household = this.households.membershipIn(householdId);
    return household !== null && canPerform({ ...household, shareGoals: true }, 'goals.write');
  }

  /** Reads the list of the active household, if the user may; a failure is in `error`. */
  load(): Promise<void> {
    return this.records.load();
  }

  /** S03. The id comes from the address bar, so it must not reach another path. */
  get(id: string): Promise<GoalInfo> {
    return this.households.send(this.http.get<GoalInfo>(`/api/goals/${encodeURIComponent(id)}`));
  }

  /** The completed cycles, newest first; a goal in its first cycle has none. */
  async cycles({ id, cycleNo }: GoalInfo): Promise<GoalCycleInfo[]> {
    if (cycleNo === 1) return [];
    return this.households.send(this.http.get<GoalCycleInfo[]>(`/api/goals/${id}/cycles`));
  }

  /** The savings rates, the active ones first; none for a member who cannot see them. */
  async rates({ id, householdId }: Pick<GoalInfo, 'id' | 'householdId'>): Promise<RateInfo[]> {
    // Not known for another household than the active one; the API says it then.
    if (householdId === this.households.activeId() && !this.households.can('rates.read')) return [];
    const rates = this.households.send(this.http.get<RateInfo[]>(`/api/goals/${id}/rates`));
    return (await visibleOrNull(rates)) ?? [];
  }

  /** The newest bookings of the current cycle. */
  async recentBookings({ id, householdId, cycleNo }: GoalInfo): Promise<BookingInfo[]> {
    const page = await this.households.send(
      this.http.get<BookingPage>(`/api/households/${householdId}/bookings`, {
        params: { goalId: id, cycleNo, pageSize: RECENT_BOOKINGS },
      }),
    );
    return page.items;
  }

  /** B01. The same body can be sent again after a lost answer (ADR 0017). */
  create(householdId: string, body: GoalCreateRequest): Promise<GoalInfo> {
    return this.records.save(
      this.http.post<GoalInfo>(`/api/households/${householdId}/goals`, body),
    );
  }

  /** B02: only the fields to change. */
  update(id: string, body: GoalUpdateRequest): Promise<GoalInfo> {
    return this.records.save(this.http.patch<GoalInfo>(`/api/goals/${id}`, body));
  }

  /** The goals as a booking has left them (B03, B04). */
  follow(goals: readonly GoalInfo[]): void {
    for (const goal of goals) this.records.put(goal);
  }

  /** Deletes a goal for good, with its bookings, savings rates and cycles. */
  async remove(id: string): Promise<void> {
    await this.records.remove(this.http.delete<null>(`/api/goals/${id}`), id);
  }
}
