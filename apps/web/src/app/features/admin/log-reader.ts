import { DestroyRef, computed, inject, signal } from '@angular/core';
import type { AdminLogPage } from '@fintrack/shared';
import { type AdminLogQuery, AdminService } from '../../core/admin/admin.service';
import { type ApiError, toApiError } from '../../core/api/api-error';
import { AdminRead } from './admin-read';

/** What the log is filtered by; `null` filters nothing. */
export type LogFilter = Required<Pick<AdminLogQuery, 'group' | 'userId'>>;

/** The entries so far, and the filter they were read with. */
interface LogList extends AdminLogPage {
  filter: LogFilter;
}

/** `view` with the next page below it; an entry that is there already is not added again. */
function append(view: LogList, { items, nextCursor }: AdminLogPage): LogList {
  const known = new Set(view.items.map(({ id }) => id));
  return {
    ...view,
    items: [...view.items, ...items.filter(({ id }) => !known.has(id))],
    nextCursor,
  };
}

/**
 * Reads the log for S35. The API gives a page and the cursor of the next one, without numbers and
 * without a total, so “Show more” adds to what is there. (The lists of transactions have numbered
 * pages and a place in the address: `PagedList`.)
 *
 * An answer counts only for the list it was asked for: if that was read again meanwhile, or another
 * filter was chosen, it is dropped. After a change of the filter the entries stay until the new ones are
 * here; if those do not come, the old ones go, as they are not what was asked for. Create it in an injection context.
 */
export class LogReader {
  private readonly admin = inject(AdminService);
  /** What is shown, with the states of every page of the administration. */
  readonly log = new AdminRead<LogList>(() => this.read());

  private readonly filterState = signal<LogFilter>({ group: null, userId: null });
  readonly filter = this.filterState.asReadonly();
  /** The filter whose entries did not come. */
  private readonly missed = signal<LogFilter | null>(null);
  /** The entries are those of another filter. */
  readonly outdated = computed(() => {
    const list = this.log.data();
    return list !== null && list.filter !== this.filter();
  });
  /** There is nothing to show for the filter. */
  readonly missing = computed(() => this.outdated() && this.missed() === this.filter());

  /** The list whose next page is on its way, and the one whose next page did not come. */
  private readonly asked = signal<LogList | null>(null);
  private readonly failed = signal<{ list: LogList; error: ApiError } | null>(null);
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

  /** `true` once the entries for the new filter are here; `false` if they failed or are outdated. */
  async filterBy(change: Partial<LogFilter>): Promise<boolean> {
    this.filterState.update((filter) => ({ ...filter, ...change }));
    await this.log.load();
    return !this.outdated() && this.log.error() === null;
  }

  /** From the newest entry on, as many as are shown: nothing old stays, and the place is kept. */
  private async read(): Promise<LogList> {
    const read = ++this.reads;
    const filter = this.filter();
    const shown = () => (this.outdated() ? 0 : (this.log.data()?.items.length ?? 0));
    try {
      let list: LogList = { ...(await this.admin.log(filter)), filter };
      while (list.nextCursor !== null && list.items.length < shown() && read === this.reads) {
        list = append(list, await this.admin.log({ ...filter, cursor: list.nextCursor }));
      }
      return list;
    } catch (error) {
      if (read === this.reads) this.missed.set(filter);
      throw error;
    }
  }

  /** “Show more”, and “Retry” after it failed. */
  async more(): Promise<'added' | 'failed' | 'dropped'> {
    const list = this.log.data();
    if (!list?.nextCursor || this.loadingMore() || this.outdated()) return 'dropped';
    const dropped = () => this.log.data() !== list || this.outdated();
    this.asked.set(list);
    this.failed.set(null);
    try {
      const page = await this.admin.log({ ...list.filter, cursor: list.nextCursor });
      if (dropped()) return 'dropped';
      this.log.replace(append(list, page));
      return 'added';
    } catch (error) {
      if (dropped()) return 'dropped';
      this.failed.set({ list, error: toApiError(error) });
      return 'failed';
    } finally {
      if (this.asked() === list) this.asked.set(null);
    }
  }
}
