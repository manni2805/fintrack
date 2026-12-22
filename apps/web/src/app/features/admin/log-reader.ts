import { DestroyRef, computed, inject, signal } from '@angular/core';
import type { AdminLogPage } from '@fintrack/shared';
import { AdminService } from '../../core/admin/admin.service';
import { type ApiError, toApiError } from '../../core/api/api-error';
import { AdminRead } from './admin-read';

/** `view` with the next page below it; an entry that is there already is not added again. */
function append(view: AdminLogPage, { items, nextCursor }: AdminLogPage): AdminLogPage {
  const known = new Set(view.items.map(({ id }) => id));
  return { items: [...view.items, ...items.filter(({ id }) => !known.has(id))], nextCursor };
}

/**
 * Reads the log for S35. The API gives a page and the cursor of the next one, without numbers and
 * without a total, so “Show more” adds to what is there. (The lists of transactions have numbered
 * pages and a place in the address: `PagedList`.)
 *
 * An answer counts only for the list it was asked for: if that was read again meanwhile, it is
 * dropped. Create it in an injection context.
 */
export class LogReader {
  private readonly admin = inject(AdminService);
  /** What is shown, with the states of every page of the administration. */
  readonly log = new AdminRead<AdminLogPage>(() => this.read());

  /** The list whose next page is on its way, and the one whose next page did not come. */
  private readonly asked = signal<AdminLogPage | null>(null);
  private readonly failed = signal<{ list: AdminLogPage; error: ApiError } | null>(null);
  readonly loadingMore = computed(() => this.asked() !== null && this.asked() === this.log.data());
  /** Why the next page is missing. */
  readonly moreError = computed(() => {
    const failed = this.failed();
    return failed !== null && failed.list === this.log.data() ? failed.error : null;
  });
  private reads = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.reads++);
  }

  /** From the newest entry on, as many as are shown: nothing old stays, and the place is kept. */
  private async read(): Promise<AdminLogPage> {
    const read = ++this.reads;
    let list = await this.admin.log();
    while (
      list.nextCursor !== null &&
      list.items.length < (this.log.data()?.items.length ?? 0) &&
      read === this.reads
    ) {
      list = append(list, await this.admin.log({ cursor: list.nextCursor }));
    }
    return list;
  }

  /** “Show more”, and “Retry” after it failed. */
  async more(): Promise<'added' | 'failed' | 'dropped'> {
    const list = this.log.data();
    if (!list?.nextCursor || this.loadingMore()) return 'dropped';
    this.asked.set(list);
    this.failed.set(null);
    try {
      const page = await this.admin.log({ cursor: list.nextCursor });
      if (this.log.data() !== list) return 'dropped';
      this.log.replace(append(list, page));
      return 'added';
    } catch (error) {
      if (this.log.data() !== list) return 'dropped';
      this.failed.set({ list, error: toApiError(error) });
      return 'failed';
    } finally {
      if (this.asked() === list) this.asked.set(null);
    }
  }
}
