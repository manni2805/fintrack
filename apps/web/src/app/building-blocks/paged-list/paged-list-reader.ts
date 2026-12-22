import { DestroyRef, inject, signal } from '@angular/core';
import { type ApiError, toApiError } from '../../core/api/api-error';
import type { ListPart, Paging } from '../../core/api/first-entries';

/** A list shows this many entries at once. */
export const LIST_PAGE_SIZE = 10;
/** How many pages an address can ask for at once where they follow one another: 1,000 entries. */
const MAX_PAGES_AT_ONCE = 100;

export interface PagedRequest<F> {
  householdId: string;
  filter: F;
  /** From 1 on. */
  page: number;
  /** One page alone (from 840 px), or everything up to it (“Load more”). */
  paged: boolean;
}

/** What the list shows: the answer of the API for a request, with all entries up to its page. */
export type PagedState<F, P> = PagedRequest<F> & P;

/** Where the entries come from. */
export interface PagedSource<F, P> {
  /** One page. */
  page: (request: PagedRequest<F>, paging: Paging) => Promise<P>;
  /** The first `count` entries. */
  first: (request: PagedRequest<F>, count: number) => Promise<P>;
}

/** Whether two requests are about the same list, on whatever page. */
export function sameList<F>(a: PagedRequest<F>, b: PagedRequest<F>): boolean {
  return a.householdId === b.householdId && JSON.stringify(a.filter) === JSON.stringify(b.filter);
}

/**
 * Reads what a list shows; create it in a field, as it uses `inject()`. The list stays until the
 * answer for another filter is there, and only the answer to the newest request counts.
 *
 * Everything up to a page is read again as a whole instead of adding the next page: if somebody adds
 * or deletes meanwhile, an entry is neither missing nor there twice.
 */
export class PagedListReader<F, P extends ListPart<unknown>> {
  readonly shown = signal<PagedState<F, P> | null>(null);
  readonly error = signal<ApiError | null>(null);
  readonly busy = signal(false);
  /** Ignores older answers, and those after the page was left. */
  private reads = 0;

  constructor(private readonly source: PagedSource<F, P>) {
    inject(DestroyRef).onDestroy(() => this.reads++);
  }

  async read(request: PagedRequest<F>): Promise<'shown' | 'failed' | 'outdated'> {
    const read = ++this.reads;
    if (this.shown()?.householdId !== request.householdId) this.shown.set(null);
    this.busy.set(true);
    this.error.set(null);
    try {
      const state = await (request.paged ? this.onePage(request) : this.upToPage(request));
      if (read !== this.reads) return 'outdated';
      this.shown.set(state);
      this.busy.set(false);
      return 'shown';
    } catch (thrown) {
      if (read !== this.reads) return 'outdated';
      const before = this.shown();
      if (before && !sameList(before, request)) this.shown.set(null);
      this.error.set(toApiError(thrown));
      this.busy.set(false);
      return 'failed';
    }
  }

  /** The last page when the list has become shorter than the address says. */
  private async onePage(request: PagedRequest<F>): Promise<PagedState<F, P>> {
    const read = (page: number) => this.source.page(request, { page, pageSize: LIST_PAGE_SIZE });
    let { page } = request;
    let part = await read(page);
    if (part.items.length === 0 && part.total > 0) {
      page = Math.ceil(part.total / LIST_PAGE_SIZE);
      part = await read(page);
    }
    return { ...request, ...part, page };
  }

  private async upToPage(request: PagedRequest<F>): Promise<PagedState<F, P>> {
    const before = this.shown();
    const next = before && sameList(before, request) ? before.page + 1 : 1;
    const page = Math.min(request.page, Math.max(next, MAX_PAGES_AT_ONCE));
    const part = await this.source.first(request, page * LIST_PAGE_SIZE);
    return { ...request, ...part, page };
  }
}
