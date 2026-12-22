import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { SessionService } from '../auth/session.service';

/**
 * What the shell reads on every page, and the banks, which other pages read only for their logos; it
 * counts only where the page shows nothing else.
 */
const BACKGROUND = /^\/api\/(?:auth\/me|config|households(?:\/[^/]+\/banks)?|notifications)$/;

const pathOf = (url: string) => url.split(/[?#]/)[0] ?? '';

/**
 * How old the data of the open page is, for the line “As of …” (states.md): the time of the oldest
 * answer among the requests since the page was opened, whether the API gave it or the device. A
 * request that got no answer counts with the last one it ever got in this tab, which the page may
 * still show.
 */
@Injectable({ providedIn: 'root' })
export class DataAge {
  private readonly times = new Map<string, number>();
  private readonly page = signal<ReadonlyMap<string, number>>(new Map());

  /** In milliseconds; `null` while the page shows no answer. */
  readonly oldest = computed<number | null>(() => {
    const all = [...this.page()];
    const own = all.filter(([key]) => !BACKGROUND.test(key));
    const times = (own.length > 0 ? own : all).map(([, at]) => at);
    return times.length > 0 ? Math.min(...times) : null;
  });

  constructor() {
    const router = inject(Router);
    let path = pathOf(router.url);
    const subscription = router.events.subscribe((event) => {
      // A filter or the next entries belong to the same page.
      if (!(event instanceof NavigationStart) || pathOf(event.url) === path) return;
      path = pathOf(event.url);
      this.page.set(new Map());
    });
    // Nothing of the last user counts for the next one.
    subscription.add(
      inject(SessionService).ended.subscribe(() => {
        this.times.clear();
        this.page.set(new Map());
      }),
    );
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  /** An answer of that time is shown now. */
  shown(key: string, at: number): void {
    this.times.set(key, at);
    this.page.update((page) => new Map(page).set(key, at));
  }

  /** The request got no answer; an earlier one may still be on the page. */
  missing(key: string): void {
    const at = this.times.get(key);
    if (at !== undefined) this.shown(key, at);
  }
}
