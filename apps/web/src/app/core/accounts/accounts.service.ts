import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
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
import { ErrorCode } from '@fintrack/shared/error-code';
import type { Observable } from 'rxjs';
import { ApiError, toApiError } from '../api/api-error';
import { SessionService } from '../auth/session.service';
import { CLOCK } from '../clock';
import { HouseholdsService } from '../households/households.service';

/** What a user can try with accounts (the policy of ADR 0011). */
export type AccountAction = 'accounts.create' | 'accounts.update' | 'balances.set';

/** S07 shows this many bookings. */
const RECENT_BOOKINGS = 5;

/** What the app knows of the accounts of one household. */
interface AccountsState {
  householdId: string;
  /** `null` until the first answer, and while the accounts are hidden. */
  accounts: AccountInfo[] | null;
  /** The API answered 404: the balances are not shared with the user, or the household is gone. */
  hidden: boolean;
  /** Why the last read failed; an older list stays. */
  error: ApiError | null;
}

const isNotFound = (error: unknown): boolean => toApiError(error).status === 404;

/** `null` instead of a 404: the user cannot see this part (ADR 0011). */
async function visibleOrNull<T>(answer: Promise<T>): Promise<T | null> {
  try {
    return await answer;
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

/**
 * The accounts of the active household (S06, S07, B09, B10). The shell reads the list for the tab
 * and its badge, the pages read it again when they open; every change goes through here, so the
 * list, the total and the badge follow at once.
 *
 * Whether the user can see the accounts says `HouseholdsService.can()`; without that right the list
 * is not asked for. The API stays the authority: when it answers 404 all the same, the accounts are
 * hidden and the rights are read again.
 */
@Injectable({ providedIn: 'root' })
export class AccountsService {
  private readonly http = inject(HttpClient);
  private readonly households = inject(HouseholdsService);
  private readonly now = inject(CLOCK);
  private readonly state = signal<AccountsState | null>(null);
  private running: { householdId: string; done: Promise<void> } | null = null;
  /** Counts the changes made here, to notice a list that was read before one of them. */
  private changes = 0;

  /** The state of the active household only: after a switch nothing of the old one is shown. */
  private readonly current = computed(() => {
    const state = this.state();
    return state?.householdId === this.households.activeId() ? state : null;
  });
  /** The rights of the session; a signal of its own, so that only a change of it counts. */
  readonly allowed = computed(() => this.households.can('accounts.read'));
  private readonly refused = computed(() => this.current()?.hidden ?? false);
  /** The accounts in the order they were created; `null` until they are known. */
  readonly list = computed(() => (this.allowed() ? (this.current()?.accounts ?? null) : null));
  /** Why there is no list, or no newer one. Without the right it is the 404 the API would answer. */
  readonly error = computed(() => {
    if (this.households.activeId() === null || this.allowed()) return this.current()?.error ?? null;
    return new ApiError(404, ErrorCode.NOT_FOUND);
  });
  /** How many accounts show “Check balance” (the badge of the tab). */
  readonly toCheck = computed(() => (this.list() ?? []).filter((a) => this.needsCheck(a)).length);
  /** Whether the user has the area: the tab of the shell. */
  readonly visible = computed(() => this.allowed() && !this.refused());

  constructor() {
    const subscription = inject(SessionService).ended.subscribe(() => this.state.set(null));
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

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
    const householdId = this.households.activeId();
    if (householdId === null || !this.allowed()) return Promise.resolve();
    if (this.running?.householdId === householdId) return this.running.done;
    const done = this.read(householdId).finally(() => {
      if (this.running?.done === done) this.running = null;
    });
    this.running = { householdId, done };
    return done;
  }

  private async read(householdId: string): Promise<void> {
    try {
      let accounts: AccountInfo[];
      let changes: number;
      do {
        changes = this.changes;
        accounts = await this.households.send(
          this.http.get<AccountInfo[]>(`/api/households/${householdId}/accounts`),
        );
      } while (changes !== this.changes);
      this.store({ householdId, accounts, hidden: false, error: null });
    } catch (thrown) {
      const error = toApiError(thrown);
      const hidden = error.status === 404;
      const accounts = hidden ? null : this.list();
      this.store({ householdId, accounts, hidden, error });
    }
  }

  /** Drops an answer for a household that is no longer the active one. */
  private store(state: AccountsState): void {
    if (state.householdId === this.households.activeId()) this.state.set(state);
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
    return this.change(
      this.http.post<AccountInfo>(`/api/households/${householdId}/accounts`, body),
    );
  }

  /** B09 in edit mode: only the fields to change. */
  update(id: string, body: AccountUpdateRequest): Promise<AccountInfo> {
    return this.change(this.http.patch<AccountInfo>(`/api/accounts/${id}`, body));
  }

  /** B10. */
  setBalance(id: string, balanceCents: number): Promise<AccountInfo> {
    const body: AccountBalanceRequest = { balanceCents };
    return this.change(this.http.put<AccountInfo>(`/api/accounts/${id}/balance`, body));
  }

  /** “Ignore” on S07: no “Check balance” for another 30 days. */
  ignoreCheck(id: string): Promise<AccountInfo> {
    return this.change(this.http.post<AccountInfo>(`/api/accounts/${id}/attention/ignore`, null));
  }

  /** Deletes an account for good; `409 ACCOUNT_HAS_GOALS` while savings goals use it. */
  async remove(id: string): Promise<void> {
    await this.households.send(this.http.delete<null>(`/api/accounts/${id}`));
    this.edit((accounts) => accounts.filter((account) => account.id !== id));
  }

  /** Sends a change and puts the account it answers into the list, a new one at the end. */
  private async change(request: Observable<AccountInfo>): Promise<AccountInfo> {
    const saved = await this.households.send(request);
    this.edit((accounts) => {
      if (this.state()?.householdId !== saved.householdId) return accounts;
      return accounts.some(({ id }) => id === saved.id)
        ? accounts.map((account) => (account.id === saved.id ? saved : account))
        : [...accounts, saved];
    });
    return saved;
  }

  private edit(apply: (accounts: AccountInfo[]) => AccountInfo[]): void {
    this.changes++;
    this.state.update((state) =>
      state?.accounts ? { ...state, accounts: apply(state.accounts) } : state,
    );
  }
}
