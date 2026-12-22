import { DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared/error-code';
import { ApiError, toApiError } from '../api/api-error';
import { Connectivity } from '../network/connectivity';
import { readAgain } from '../network/read-again';
import type { HouseholdRecord } from './household-list';
import { HouseholdsService } from './households.service';

/** Where the page of a record gets its content from. */
export interface RecordSource<T, P> {
  /** Reads the record; the id comes from the address bar. */
  get: (id: string) => Promise<T>;
  /** Reads what else the page shows; `null` when the user cannot see it. */
  parts: (record: T) => Promise<P | null>;
  /**
   * The household that shows the record, if that need not be the one it belongs to (the shared tax
   * exemption, ADR 0011); `null` when none does, and then the record does not exist for the user.
   */
  shownIn?: (record: T) => Promise<string | null>;
  /** The page of all records, where Back leads. */
  listUrl: string;
}

/**
 * The record a detail page shows, by the `:id` of its route: create it in a field of the page, as
 * it uses `inject()`. A record the user cannot see does not exist (404, ADR 0011).
 *
 * The app shows one household at a time, so a record of another household (a link from elsewhere)
 * makes that household active first, and switching the household leaves the page.
 */
export class HouseholdRecordPage<T extends HouseholdRecord, P> {
  private readonly households = inject(HouseholdsService);
  private readonly online = inject(Connectivity).online;
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly params = toSignal(inject(ActivatedRoute).paramMap, { requireSync: true });
  private readonly id = computed(() => this.params().get('id') ?? '');

  readonly record = signal<T | null>(null);
  /** `null` until they are loaded, and when the user cannot see them. */
  readonly parts = signal<P | null>(null);
  readonly error = signal<ApiError | null>(null);
  readonly loading = computed(() => this.record() === null && this.error() === null);
  /** Ignores answers for a record that is no longer the one shown, or after leaving the page. */
  private loads = 0;
  private reading = 0;
  private household = this.households.activeId();
  /** The household that shows the record. */
  private home: string | null = null;

  constructor(private readonly source: RecordSource<T, P>) {
    this.destroyRef.onDestroy(() => this.loads++);
    readAgain(() => void this.load());
    effect(() => {
      this.id();
      untracked(() => {
        this.record.set(null);
        this.parts.set(null);
        this.home = null;
        void this.load();
      });
    });
    effect(() => {
      const active = this.households.activeId();
      if (!active || active === this.household) return;
      this.household = active;
      if (active !== this.home) this.goToList();
    });
  }

  async load(): Promise<void> {
    const load = ++this.loads;
    this.reading++;
    this.error.set(null);
    try {
      const record = await this.source.get(this.id());
      if (load !== this.loads) return;
      const home = this.source.shownIn ? await this.source.shownIn(record) : record.householdId;
      if (load !== this.loads) return;
      if (home === null) throw new ApiError(404, ErrorCode.NOT_FOUND);
      this.home = home;
      this.record.set(record);
      if (home !== this.households.activeId() && this.online())
        await this.households.switchTo(home);
      const parts = await this.source.parts(record);
      if (load === this.loads) this.parts.set(parts);
    } catch (thrown) {
      if (load !== this.loads) return;
      const error = toApiError(thrown);
      // Nothing of a record that has disappeared meanwhile stays on the page.
      if (error.status === 404) this.record.set(null);
      this.error.set(error);
    } finally {
      this.reading--;
    }
  }

  /** Whether an answer is on its way that may be older than what the page shows. */
  isReading(): boolean {
    return this.reading > 0;
  }

  /** Whether the page is still open and shows this record, after an action has ended. */
  shows(record: T): boolean {
    return !this.destroyRef.destroyed && this.id() === record.id;
  }

  /** Shows the record as the action left it; `gone` when it no longer exists for the user. */
  async run(action: (record: T) => Promise<T | 'gone' | undefined>): Promise<void> {
    const record = this.record();
    if (!record) return;
    const result = await action(record);
    if (!this.shows(record)) return;
    if (result === 'gone') await this.load();
    else if (result) this.record.set(result);
  }

  goToList(): void {
    void this.router.navigateByUrl(this.source.listUrl);
  }
}
