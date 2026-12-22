import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import type {
  OverviewResponse,
  PageViewsUpdate,
  PreferencesResponse,
  PreferencesUpdateRequest,
} from '@fintrack/shared';
import { type ApiError, toApiError } from '../api/api-error';
import { SessionService } from '../auth/session.service';
import { HouseholdsService } from '../households/households.service';

/** The sections to show or hide; `null` is “Reset”. */
export type SectionsUpdate = NonNullable<PageViewsUpdate['home']> | null;

/** What the app knows of the overview of one household. */
interface OverviewState {
  householdId: string;
  /** `null` until the first answer, and after a 404. */
  overview: OverviewResponse | null;
  /** Why the last read failed; an older overview stays. */
  error: ApiError | null;
}

/**
 * The start page S01 in one answer: `GET /api/households/:hid/overview` with the key figures, the
 * goals coming due and the newest bookings of the active household. A part the household does not
 * share with the user is `null` (ADR 0011). The page reads it whenever something it shows may have
 * changed; until the answer comes the older one stays, and nothing of another household or of a
 * previous session is shown.
 */
@Injectable({ providedIn: 'root' })
export class OverviewService {
  private readonly http = inject(HttpClient);
  private readonly households = inject(HouseholdsService);
  private readonly state = signal<OverviewState | null>(null);
  /** Counts the reads and the sessions that ended: only the answer of the last read counts. */
  private reads = 0;

  private readonly current = computed(() => {
    const state = this.state();
    return state?.householdId === this.households.activeId() ? state : null;
  });
  /** The overview of the active household; `null` until it is known. */
  readonly overview = computed(() => this.current()?.overview ?? null);
  /** Why there is no overview, or no newer one. */
  readonly error = computed(() => this.current()?.error ?? null);

  constructor() {
    const subscription = inject(SessionService).ended.subscribe(() => {
      this.reads++;
      this.state.set(null);
    });
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  /**
   * B23: which sections the user sees in this household – only those to change, or `null` to put all
   * back to their defaults. The overview has to be read again afterwards.
   */
  async saveSections(householdId: string, home: SectionsUpdate): Promise<void> {
    const body: PreferencesUpdateRequest = { pageViews: { [householdId]: { home } } };
    await this.households.send(this.http.patch<PreferencesResponse>('/api/me/preferences', body));
  }

  /**
   * Reads the overview of the active household. Resolves with the error of this read, if it failed;
   * a 404 (the household is gone for the user) leaves nothing to show, and the rights are read again.
   */
  async load(): Promise<ApiError | null> {
    const householdId = this.households.activeId();
    if (householdId === null) return null;
    const read = ++this.reads;
    const latest = () => read === this.reads && householdId === this.households.activeId();
    try {
      const overview = await this.households.send(
        this.http.get<OverviewResponse>(`/api/households/${householdId}/overview`),
      );
      if (latest()) this.state.set({ householdId, overview, error: null });
      return null;
    } catch (thrown) {
      const error = toApiError(thrown);
      if (!latest()) return null;
      const overview = error.status === 404 ? null : this.overview();
      this.state.set({ householdId, overview, error });
      return error;
    }
  }
}
