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
import { type Observable, firstValueFrom } from 'rxjs';
import { type ApiError, toApiError } from '../api/api-error';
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
async function visibleOrNull<T>(request: Observable<T>): Promise<T | null> {
  try {
    return await firstValueFrom(request);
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
 * Whether a member can see the accounts is not in the session: the sharing switches are only in
 * `GET /api/households/:hid`. The list says it as well – the API answers 404 while the balances are
 * not shared – so no second request is needed. Permissions come from the shared policy; the server
 * stays the authority.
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
  /** The accounts in the order they were created; `null` until they are known. */
  readonly list = computed(() => this.current()?.accounts ?? null);
  readonly hidden = computed(() => this.current()?.hidden ?? false);
  readonly error = computed(() => this.current()?.error ?? null);
  /** How many accounts show “Check balance” (the badge of the tab). */
  readonly toCheck = computed(() => (this.list() ?? []).filter((a) => this.needsCheck(a)).length);
  /** Whether the user has the area: admins always, members once the API has shown the list. */
  readonly visible = computed(() => {
    const household = this.households.active();
    if (!household || this.hidden()) return false;
    return household.role === 'admin' || this.list() !== null;
  });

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
    const household = account
      ? this.households.households().find(({ id }) => id === account.householdId)
      : this.households.active();
    if (!household) return false;
    // Only the balances matter here; who was given an account can see them.
    const shared = account !== undefined || this.list() !== null;
    return canPerform(
      {
        ...household,
        shareBalances: shared,
        shareGoals: false,
        shareRates: false,
        shareExemption: false,
      },
      action,
      { ownsAccount: account?.ownedByMe === true },
    );
  }

  /** Reads the list of the active household; a failure is in `error` and `hidden`. */
  load(): Promise<void> {
    const householdId = this.households.activeId();
    if (householdId === null) return Promise.resolve();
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
        accounts = await firstValueFrom(
          this.http.get<AccountInfo[]>(`/api/households/${householdId}/accounts`),
        );
      } while (changes !== this.changes);
      this.store({ householdId, accounts, hidden: false, error: null });
    } catch (thrown) {
      const error = toApiError(thrown);
      const hidden = error.status === 404;
      const accounts = hidden ? null : this.list();
      const wasAdmin = this.households.active()?.role === 'admin';
      this.store({ householdId, accounts, hidden, error });
      // An admin always sees the accounts: the role or the household is gone.
      if (hidden && wasAdmin) await this.households.refresh().catch(() => undefined);
    }
  }

  /** Drops an answer for a household that is no longer the active one. */
  private store(state: AccountsState): void {
    if (state.householdId === this.households.activeId()) this.state.set(state);
  }

  /** S07. The id comes from the address bar, so it must not reach another path. */
  get(id: string): Promise<AccountInfo> {
    return firstValueFrom(this.http.get<AccountInfo>(`/api/accounts/${encodeURIComponent(id)}`));
  }

  /** The savings goals that use the account; `null` if the user cannot see the goals. */
  goals(id: string): Promise<GoalInfo[] | null> {
    return visibleOrNull(this.http.get<GoalInfo[]>(`/api/accounts/${id}/goals`));
  }

  /** The newest bookings of the goals on this account; `null` if the user cannot see the goals. */
  async recentBookings(account: AccountInfo): Promise<BookingInfo[] | null> {
    const page = await visibleOrNull(
      this.http.get<BookingPage>(`/api/households/${account.householdId}/bookings`, {
        params: { accountId: account.id, pageSize: RECENT_BOOKINGS },
      }),
    );
    return page?.items ?? null;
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
    await firstValueFrom(this.http.delete<null>(`/api/accounts/${id}`));
    this.edit((accounts) => accounts.filter((account) => account.id !== id));
  }

  /** Sends a change and puts the account it answers into the list, a new one at the end. */
  private async change(request: Observable<AccountInfo>): Promise<AccountInfo> {
    const saved = await firstValueFrom(request);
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
