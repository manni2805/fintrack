import { DOCUMENT } from '@angular/common';
import {
  Directive,
  ElementRef,
  Injector,
  type Signal,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, type ParamMap } from '@angular/router';
import { readAgain } from '../../core/network/read-again';
import { WideLayout } from '../../core/layout/wide-layout';
import type { ListPart } from '../../core/api/first-entries';
import type { OpenedRecord, PageHistory } from '../../core/routing/page-history';
import { LOADING_DELAY, delayedLoading } from '../loading-delay/loading-delay';
import { PageFocus, isFocusLost } from '../page-focus/page-focus';
import {
  LIST_PAGE_SIZE,
  type PagedListReader,
  type PagedRequest,
  type PagedState,
  sameList,
} from './paged-list-reader';

/** The last page the API answers. */
const MAX_PAGE = 1_000_000;

/** The page in the address, from 1 on. Below 840 px the list shows everything up to that page. */
export function readPage(params: ParamMap): number {
  const page = params.get('page') ?? '';
  const number = /^[0-9]{1,7}$/.test(page) ? Number(page) : 1;
  return number >= 1 && number <= MAX_PAGE ? number : 1;
}

/**
 * What every list with a filter does, for the component of that list to extend: ten entries per page,
 * from 840 px with `pn-pagination`, below with “Load more”. The page is in the address (`page`), so
 * that Back and a reload show the same entries; below 840 px it means everything up to that page.
 *
 * After a change of the filter the number is announced; the focus stays where it is. After “Load more”
 * the first new entry gets it, after Back from the page of an entry the one that was opened.
 *
 * The template marks “Load more” with `#moreButton`.
 */
@Directive()
export abstract class PagedList<T extends { id: string }, F, P extends ListPart<T>> {
  protected abstract readonly link: PageHistory;
  protected abstract readonly reader: PagedListReader<F, P>;
  /** Which list it is. */
  protected abstract readonly source: Signal<Pick<PagedRequest<F>, 'householdId' | 'filter'>>;
  /** Only the first entries, whatever the address says. */
  abstract readonly preview: Signal<boolean>;
  /** The user has set a filter: without entries “Reset filters” is offered. */
  abstract readonly narrowed: Signal<boolean>;
  /** The API does not know something in the filter (any more). */
  protected abstract onMissing(): void;
  /** What is announced after a change of the filter. */
  protected abstract countText(shown: P): string;
  /** Gives the row of an entry the focus; `false` when it is not there. */
  protected abstract focusRow(id: string): boolean;

  private readonly route = inject(ActivatedRoute);
  private readonly focus = inject(PageFocus);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly wide = inject(WideLayout).wide;
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  private readonly moreButton = viewChild('moreButton', { read: ElementRef<HTMLElement> });

  /** Whether `narrowed` was true for the entries that are shown, while others may be loading. */
  private readonly shownNarrowed = signal(false);
  /** Whether anything is known to show: the entries, or that there are none. */
  readonly known = computed(() => this.reader.shown() !== null);
  /** There is nothing at all, so there is nothing to filter either. */
  readonly nothing = computed(() => this.reader.shown()?.total === 0 && !this.shownNarrowed());
  private readonly request = computed<PagedRequest<F>>(
    () => ({
      ...this.source(),
      page: this.preview() ? 1 : readPage(this.query()),
      paged: this.wide() && !this.preview(),
    }),
    { equal: (a, b) => sameList(a, b) && a.page === b.page && a.paged === b.paged },
  );

  /** The new number after a change of the filter, for screen readers. */
  protected readonly announced = signal('');
  protected readonly skeleton = delayedLoading(
    computed(() => this.reader.shown() === null && this.reader.error() === null),
  );
  private readonly isLoadingMore = computed(() => {
    const shown = this.reader.shown();
    const request = this.request();
    return this.reader.busy() && shown !== null && asksForMore(shown, request);
  });
  protected readonly loadingMore = delayedLoading(this.isLoadingMore, LOADING_DELAY.button);
  protected readonly slow = delayedLoading(
    computed(() => this.reader.busy() && !this.isLoadingMore()),
  );

  constructor() {
    readAgain(() => this.read());
    effect(() => {
      this.request();
      untracked(() => this.read());
    });
  }

  protected read(): void {
    void this.show(this.request());
  }

  private async show(request: PagedRequest<F>): Promise<void> {
    const before = this.reader.shown();
    const filtered = before !== null && !sameList(before, request);
    const narrowed = this.narrowed();
    // Empty first, so that the same number is said again.
    if (filtered) this.announced.set('');
    const result = await this.reader.read(request);
    const shown = this.reader.shown();
    if (result === 'failed') {
      if (this.reader.error()?.status === 404) this.onMissing();
      if (before) this.offerRetry();
    }
    if (result !== 'shown' || !shown) return;
    this.shownNarrowed.set(narrowed);
    if (filtered) this.announced.set(this.countText(shown));
    this.placeFocus(before, shown);
  }

  /** “Load more” is disabled while it reads and loses the focus; then “Retry” is the way on. */
  private offerRetry(): void {
    afterNextRender(
      () => {
        if (!isFocusLost(this.document)) return;
        const retry = this.host.querySelector<HTMLElement>('ft-load-problem button');
        if (retry) retry.focus();
        else this.focus.keep();
      },
      { injector: this.injector },
    );
  }

  /** Runs before the new entries are rendered, while the old ones still have the focus. */
  private placeFocus(before: PagedState<F, P> | null, shown: PagedState<F, P>): void {
    const active = this.document.activeElement;
    const inside = this.host.contains(active);
    const loadedMore =
      before !== null &&
      asksForMore(before, shown) &&
      (isFocusLost(this.document) || active === this.moreButton()?.nativeElement);
    const turned = before !== null && before.page !== shown.page;
    const opened: OpenedRecord | null = before === null ? this.link.takeOpened() : null;
    afterNextRender(
      () => {
        const focus = (index: number) => {
          const entry = shown.items[index];
          if (!entry || !this.focusRow(entry.id)) this.focus.keep();
        };
        if (opened) {
          this.document.defaultView?.scrollTo({ top: opened.scrollY, behavior: 'instant' });
          if (!isFocusLost(this.document)) return;
          if (!this.focusRow(opened.id)) this.focus.keep();
        } else if (loadedMore) {
          focus(Math.min(before.items.length, shown.items.length - 1));
        } else if ((inside || turned) && isFocusLost(this.document)) {
          focus(0);
        }
      },
      { injector: this.injector },
    );
  }

  protected pages({ total }: P): number {
    return Math.ceil(total / LIST_PAGE_SIZE);
  }

  protected goTo(page: number): void {
    // The first page needs no place in the address.
    this.link.changeQuery(this.route, {
      ...this.route.snapshot.queryParams,
      page: page > 1 ? page : undefined,
    });
  }

  protected more({ page }: PagedRequest<F>): void {
    // After a failure the address already has the page.
    if (this.request().page === page + 1) this.read();
    else this.goTo(page + 1);
  }
}

/** Whether `after` is the same list as `before` with the next entries below it. */
function asksForMore<F>(before: PagedRequest<F>, after: PagedRequest<F>): boolean {
  return !before.paged && !after.paged && sameList(before, after) && after.page > before.page;
}
