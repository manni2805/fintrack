import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  DEFAULT_PAGE_VIEWS,
  type PageKey,
  type PageViews,
  type PageViewsUpdate,
  type PreferencesResponse,
  type PreferencesUpdateRequest,
} from '@fintrack/shared';
import { firstValueFrom } from 'rxjs';
import { ForegroundRefresh } from '../auth/foreground-refresh';
import { SessionService } from '../auth/session.service';
import { HouseholdsService } from '../households/households.service';
import { readAgain } from '../network/read-again';

const PREFERENCES_URL = '/api/me/preferences';

/** The sections of a page to show or hide; `null` is “Reset”. */
export type SectionsUpdate<Page extends PageKey = PageKey> = Exclude<
  PageViewsUpdate[Page],
  undefined
>;

/**
 * Which sections of the pages the user sees (B23), per household: `pageViews` of the preferences. It
 * is kept in memory for the session, so a page that opens again knows it at once. The overview does
 * not ask here: its own answer has only the sections that are switched on.
 */
@Injectable({ providedIn: 'root' })
export class PageViewsService {
  private readonly http = inject(HttpClient);
  private readonly households = inject(HouseholdsService);
  /** By household; `null` until the first read of the session has ended. */
  private readonly known = signal<PreferencesResponse['pageViews'] | null>(null);
  /** Counts the reads, the changes and the sessions that ended: an answer they overtook is dropped. */
  private reads = 0;

  constructor() {
    const subscription = inject(SessionService).ended.subscribe(() => {
      this.reads++;
      this.known.set(null);
    });
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  /**
   * The sections of a page in a household; `null` while they are not known, when the page must not
   * show one that may be switched off. If they cannot be read, these are the defaults.
   */
  of<Page extends PageKey>(householdId: string, page: Page): Readonly<PageViews[Page]> | null {
    const known = this.known();
    return known && (known[householdId] ?? DEFAULT_PAGE_VIEWS)[page];
  }

  /** Reads the choice. A failure is quiet: what is known stays. */
  async load(): Promise<void> {
    const read = ++this.reads;
    try {
      const { pageViews } = await firstValueFrom(
        this.http.get<PreferencesResponse>(PREFERENCES_URL),
      );
      if (read === this.reads) this.known.set(pageViews);
    } catch {
      if (read === this.reads) this.known.update((known) => known ?? {});
    }
  }

  /**
   * Which sections of a page the user sees in this household – only those to change, or `null` to put
   * all back to their defaults.
   */
  async save<Page extends PageKey>(
    householdId: string,
    page: Page,
    changes: SectionsUpdate<Page>,
  ): Promise<void> {
    const body: PreferencesUpdateRequest = { pageViews: { [householdId]: { [page]: changes } } };
    const { pageViews } = await this.households.send(
      this.http.patch<PreferencesResponse>(PREFERENCES_URL, body),
    );
    this.reads++;
    this.known.set(pageViews);
  }
}

/**
 * The service for a page that shows only the chosen sections. It reads the choice when the page
 * opens, after a switch of the household (which empties the offline cache, ADR 0028), in the
 * foreground and when FinTrack can be reached again. Call it where `inject()` works.
 */
export function readPageViews(): PageViewsService {
  const views = inject(PageViewsService);
  const households = inject(HouseholdsService);
  const read = () => void views.load();
  effect(() => {
    if (households.activeId()) untracked(read);
  });
  readAgain(read);
  inject(ForegroundRefresh).returned.pipe(takeUntilDestroyed()).subscribe(read);
  return views;
}
