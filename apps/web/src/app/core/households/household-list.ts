import { HttpClient } from '@angular/common/http';
import { DestroyRef, computed, inject, signal } from '@angular/core';
import type { HouseholdAction } from '@fintrack/shared';
import { ErrorCode } from '@fintrack/shared/error-code';
import type { Observable } from 'rxjs';
import { ApiError, toApiError } from '../api/api-error';
import { SessionService } from '../auth/session.service';
import { HouseholdsService } from './households.service';

/** A record that belongs to a household, e.g. an account or a savings goal. */
export interface HouseholdRecord {
  id: string;
  householdId: string;
}

/** What the app knows of the records of one household. */
interface ListState<T> {
  householdId: string;
  /** `null` until the first answer, and while the records are hidden. */
  records: T[] | null;
  /** The API answered 404: the area is not shared with the user, or the household is gone. */
  hidden: boolean;
  /** Why the last read failed; an older list stays. */
  error: ApiError | null;
}

/** The records of a list need an id and their household only where `put()` or `remove()` changes them. */
const idOf = (record: object) => (record as Partial<HouseholdRecord>).id;

export interface HouseholdListOptions<T> {
  /** The last part of `/api/households/:hid/…`. */
  path: string;
  /** The right to see the records (ADR 0011). */
  right: HouseholdAction;
  /** The order of the API, for a record that was added or changed here; without it a new one is last. */
  compare?: (a: T, b: T) => number;
}

/** `null` instead of a 404: the user cannot see this part (ADR 0011). */
export async function visibleOrNull<T>(answer: Promise<T>): Promise<T | null> {
  try {
    return await answer;
  } catch (error) {
    if (toApiError(error).status === 404) return null;
    throw error;
  }
}

/**
 * The records of one kind in the active household, for the service of that kind: create it in a
 * field, as it uses `inject()`. Every change goes through `save()`, `put()`, `remove()` or `change()`, so the
 * pages and the shell follow at once; after a switch nothing of the old household is shown.
 *
 * Whether the user can see the records says `HouseholdsService.can()`; without that right the list is
 * not asked for. The API stays the authority: when it answers 404 all the same, the records are
 * hidden and the rights are read again.
 */
export class HouseholdList<T extends object> {
  private readonly http = inject(HttpClient);
  private readonly households = inject(HouseholdsService);
  private readonly state = signal<ListState<T> | null>(null);
  private running: { householdId: string; done: Promise<void> } | null = null;
  /** Counts the changes made here, to notice a list that was read before one of them. */
  private changes = 0;
  /** Counts the sessions that ended here: their questions fail, which is no error of the next one. */
  private ends = 0;

  /** The state of the active household only. */
  private readonly current = computed(() => {
    const state = this.state();
    return state?.householdId === this.households.activeId() ? state : null;
  });
  /** The rights of the session; a signal of its own, so that only a change of it counts. */
  readonly allowed = computed(() => this.households.can(this.options.right));
  private readonly refused = computed(() => this.current()?.hidden ?? false);
  /** The records in the order of the API; `null` until they are known. */
  readonly list = computed(() => (this.allowed() ? (this.current()?.records ?? null) : null));
  /** Why there is no list, or no newer one. Without the right it is the 404 the API would answer. */
  readonly error = computed(() => {
    if (this.households.activeId() === null || this.allowed()) return this.current()?.error ?? null;
    return new ApiError(404, ErrorCode.NOT_FOUND);
  });
  /** Whether the user has the area: the tab of the shell. */
  readonly visible = computed(() => this.allowed() && !this.refused());

  constructor(private readonly options: HouseholdListOptions<T>) {
    const subscription = inject(SessionService).ended.subscribe(() => {
      this.ends++;
      this.state.set(null);
    });
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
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

  /** The same after a change that is not in the list: a read that has begun before starts over. */
  reload(): Promise<void> {
    this.changes++;
    return this.load();
  }

  private async read(householdId: string): Promise<void> {
    const ends = this.ends;
    try {
      let records: T[];
      let changes: number;
      do {
        changes = this.changes;
        records = await this.households.send(
          this.http.get<T[]>(`/api/households/${householdId}/${this.options.path}`),
        );
      } while (changes !== this.changes);
      this.store({ householdId, records, hidden: false, error: null });
    } catch (thrown) {
      if (ends !== this.ends) return;
      const error = toApiError(thrown);
      const hidden = error.status === 404;
      this.store({ householdId, records: hidden ? null : this.list(), hidden, error });
    }
  }

  /** Drops an answer for a household that is no longer the active one. */
  private store(state: ListState<T>): void {
    if (state.householdId === this.households.activeId()) this.state.set(state);
  }

  /** Sends a change and puts the record it answers into the list. */
  async save(request: Observable<T & HouseholdRecord>): Promise<T> {
    const saved = await this.households.send(request);
    this.put(saved);
    return saved;
  }

  /**
   * Puts a record into the list as another change has left it. `listedIn` is the household of the
   * list, if it is not that of the record (the shared tax exemption, ADR 0011).
   */
  put(saved: T & HouseholdRecord, listedIn = saved.householdId): void {
    this.edit((records) => {
      if (this.state()?.householdId !== listedIn) return records;
      const changed = records.some((record) => idOf(record) === saved.id)
        ? records.map((record) => (idOf(record) === saved.id ? saved : record))
        : [...records, saved];
      return this.options.compare ? changed.sort(this.options.compare) : changed;
    });
  }

  /** Sends a deletion and takes the record out of the list. */
  async remove(request: Observable<unknown>, id: string): Promise<void> {
    await this.households.send(request);
    this.edit((records) => records.filter((record) => idOf(record) !== id));
  }

  /**
   * Changes the list of a household as a change has left it, for records without an id. That of
   * another household than the active one is read anyway when it becomes active.
   */
  change(householdId: string, apply: (records: T[]) => T[]): void {
    if (householdId !== this.households.activeId()) return;
    this.edit((records) => (this.state()?.householdId === householdId ? apply(records) : records));
  }

  private edit(apply: (records: T[]) => T[]): void {
    this.changes++;
    this.state.update((state) =>
      state?.records ? { ...state, records: apply(state.records) } : state,
    );
  }
}
