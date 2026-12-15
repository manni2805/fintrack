import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject } from '@angular/core';
import {
  type AccountBalanceRequest,
  type AccountCreateRequest,
  type AccountInfo,
  type AccountUpdateRequest,
  type BookingInfo,
  type BookingPage,
  type GoalInfo,
  canPerform,
  needsBalanceCheck,
} from '@fintrack/shared';
import { CLOCK } from '../clock';
import { HouseholdList, visibleOrNull } from '../households/household-list';
import { HouseholdsService } from '../households/households.service';

/** What a user can try with accounts (the policy of ADR 0011). */
export type AccountAction = 'accounts.create' | 'accounts.update' | 'balances.set';

/** S07 shows this many bookings. */
const RECENT_BOOKINGS = 5;

/**
 * The accounts of the active household (S06, S07, B09, B10). The shell reads the list for the tab
 * and its badge, the pages read it again when they open; every change goes through here, so the
 * list, the total and the badge follow at once.
 */
@Injectable({ providedIn: 'root' })
export class AccountsService {
  private readonly http = inject(HttpClient);
  private readonly households = inject(HouseholdsService);
  private readonly now = inject(CLOCK);
  private readonly records = new HouseholdList<AccountInfo>({
    path: 'accounts',
    right: 'accounts.read',
  });

  /** Whether the rights of the session include the accounts. */
  readonly allowed = this.records.allowed;
  /** The accounts in the order they were created; `null` until they are known. */
  readonly list = this.records.list;
  /** Why there is no list, or no newer one. */
  readonly error = this.records.error;
  /** Whether the user has the area: the tab of the shell. */
  readonly visible = this.records.visible;
  /** How many accounts show “Check balance” (the badge of the tab). */
  readonly toCheck = computed(() => (this.list() ?? []).filter((a) => this.needsCheck(a)).length);

  needsCheck(account: AccountInfo): boolean {
    return needsBalanceCheck(account, this.now());
  }

  /** The balance was set within the last 30 days, whether or not the reminder was ignored. */
  isUpToDate(account: AccountInfo): boolean {
    return !this.needsCheck({ ...account, attentionIgnoredAt: null });
  }

  /** What the policy allows, for creating in the active household or for one account. */
  can(action: 'accounts.create'): boolean;
  can(action: Exclude<AccountAction, 'accounts.create'>, account: AccountInfo): boolean;
  can(action: AccountAction, account?: AccountInfo): boolean {
    if (!account) return this.visible() && this.households.can(action);
    const household = this.households.membershipIn(account.householdId);
    // Who was given an account can see it.
    return (
      household !== null &&
      canPerform({ ...household, shareBalances: true }, action, { ownsAccount: account.ownedByMe })
    );
  }

  /** Reads the list of the active household, if the user may; a failure is in `error`. */
  load(): Promise<void> {
    return this.records.load();
  }

  /** S07. The id comes from the address bar, so it must not reach another path. */
  get(id: string): Promise<AccountInfo> {
    return this.households.send(
      this.http.get<AccountInfo>(`/api/accounts/${encodeURIComponent(id)}`),
    );
  }

  /** The savings goals that use the account; `null` if the user cannot see the goals. */
  async goals(account: AccountInfo): Promise<GoalInfo[] | null> {
    if (!this.seesGoals(account)) return null;
    return visibleOrNull(
      this.households.send(this.http.get<GoalInfo[]>(`/api/accounts/${account.id}/goals`)),
    );
  }

  /** The newest bookings of the goals on this account; `null` if the user cannot see the goals. */
  async recentBookings(account: AccountInfo): Promise<BookingInfo[] | null> {
    if (!this.seesGoals(account)) return null;
    const page = await visibleOrNull(
      this.households.send(
        this.http.get<BookingPage>(`/api/households/${account.householdId}/bookings`, {
          params: { accountId: account.id, pageSize: RECENT_BOOKINGS },
        }),
      ),
    );
    return page?.items ?? null;
  }

  /** Not known for another household than the active one; the API says it then. */
  private seesGoals({ householdId }: AccountInfo): boolean {
    return householdId !== this.households.activeId() || this.households.can('goals.read');
  }

  /** B09. The same body can be sent again after a lost answer (ADR 0017). */
  create(householdId: string, body: AccountCreateRequest): Promise<AccountInfo> {
    return this.records.save(
      this.http.post<AccountInfo>(`/api/households/${householdId}/accounts`, body),
    );
  }

  /** B09 in edit mode: only the fields to change. */
  update(id: string, body: AccountUpdateRequest): Promise<AccountInfo> {
    return this.records.save(this.http.patch<AccountInfo>(`/api/accounts/${id}`, body));
  }

  /** B10. */
  setBalance(id: string, balanceCents: number): Promise<AccountInfo> {
    const body: AccountBalanceRequest = { balanceCents };
    return this.records.save(this.http.put<AccountInfo>(`/api/accounts/${id}/balance`, body));
  }

  /** “Ignore” on S07: no “Check balance” for another 30 days. */
  ignoreCheck(id: string): Promise<AccountInfo> {
    return this.records.save(
      this.http.post<AccountInfo>(`/api/accounts/${id}/attention/ignore`, null),
    );
  }

  /** Deletes an account for good; `409 ACCOUNT_HAS_GOALS` while savings goals use it. */
  async remove(id: string): Promise<void> {
    await this.records.remove(this.http.delete<null>(`/api/accounts/${id}`), id);
  }
}
