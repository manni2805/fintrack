import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { ErrorCode, type BookingInfo } from '@fintrack/shared';
import { NOW, bookingInfo, goalInfo } from '../../../testing/accounts';
import { PRIVATE_ID } from '../../../testing/households';
import { withoutLoadingStates } from '../../../testing/loading-states';
import {
  LEVEL_1,
  answerCsrf,
  blur,
  button,
  click,
  failWith,
  focused,
  http,
  openSignedIn,
  provideTestApp,
  settle,
  textOf,
} from '../../../testing/test-app';
import { FakeWideQuery } from '../../../testing/wide-layout';
import { BookingsService } from '../../core/bookings/bookings.service';
import { CLOCK } from '../../core/clock';
import { WIDE_LAYOUT_QUERY } from '../../core/layout/wide-layout';
import { readFilter } from './booking-filter';
import { BookingLink } from './booking-link';
import { BookingList } from './booking-list';

const URL = `/api/households/${PRIVATE_ID}/bookings`;

@Component({
  imports: [BookingList],
  template: `<h1>Transactions</h1>
    <button type="button" (click)="show('in')">Paid in</button>
    <ft-booking-list
      [householdId]="householdId"
      [filter]="filter()"
      [narrowed]="filter().type !== undefined"
      [preview]="preview()"
      (resetFilters)="show()"
      (missing)="log.push('missing')"
      (showAll)="log.push('showAll')"
    />`,
})
class Page {
  static preview = false;
  private readonly link = inject(BookingLink);
  private readonly route = inject(ActivatedRoute);
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  protected readonly householdId = PRIVATE_ID;
  protected readonly filter = computed(() => readFilter(this.query()));
  protected readonly preview = signal(Page.preview);
  readonly log: string[] = log;
  protected show(type?: string): void {
    this.link.changeQuery(this.route, type ? { type } : {});
  }
}
@Component({ template: '<h1>Transaction</h1>' })
class Detail {}

const log: string[] = [];

const some = (count: number, from = 1): BookingInfo[] =>
  Array.from({ length: count }, (_, i) =>
    bookingInfo({ id: `b${from + i}`, amountCents: (from + i) * 100 }),
  );

describe('ft-booking-list', () => {
  withoutLoadingStates();
  const wide = new FakeWideQuery(false);
  beforeEach(() => {
    wide.matches = false;
    Page.preview = false;
    log.length = 0;
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({
          routes: [
            { path: 'transactions', component: Page },
            { path: 'transactions/:id', component: Detail },
          ],
        }),
        { provide: CLOCK, useValue: () => NOW },
        { provide: WIDE_LAYOUT_QUERY, useValue: wide },
      ],
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  const answer = (query: string, items: BookingInfo[], total = items.length) =>
    http().expectOne(`${URL}?${query}`).flush({ items, total, page: 1, pageSize: 10 });
  const amounts = (root: HTMLElement) =>
    [...root.querySelectorAll('.pn-row-value')].map((value) =>
      textOf(value).replace(/[^0-9.]/g, ''),
    );
  const status = (root: HTMLElement) =>
    textOf(root.querySelector('ft-booking-list [role="status"]'));
  const count = (root: HTMLElement) => textOf(root.querySelector('.ft-booking-list-count'));
  const focusedRow = () => textOf(document.activeElement?.querySelector('.pn-row-value'));
  const url = () => TestBed.inject(Router).url;

  async function open(path: string, query: string, items: BookingInfo[], total = items.length) {
    const page = await openSignedIn(path);
    answer(query, items, total);
    await page.refresh();
    return page;
  }

  it('shows the entries with their number, and no button when that is all', async () => {
    const { root } = await open('/transactions', 'page=1&pageSize=10', some(2));
    expect(count(root)).toBe('2 transactions');
    expect(amounts(root)).toEqual(['1.00', '2.00']);
    expect(button(root, 'Load more')).toBeUndefined();
    expect(root.querySelector('pn-pagination')).toBeNull();
    // The number is there to read; only a change of the filter is announced.
    expect(status(root)).toBe('');
  });

  describe('below 840 px', () => {
    it('loads more below the list and gives the first new entry the focus', async () => {
      const { root, refresh } = await open('/transactions', 'page=1&pageSize=10', some(10), 23);
      button(root, 'Load more')?.focus();
      click(root, 'Load more');
      await refresh();
      expect(url()).toBe('/transactions?page=2');
      expect(amounts(root)).toHaveLength(10);
      answer('page=1&pageSize=20', some(20), 23);
      await refresh();
      expect(amounts(root)).toHaveLength(20);
      expect(focusedRow()).toContain('11.00');
      expect(button(root, 'Load more')).toBeDefined();

      click(root, 'Load more');
      await refresh();
      answer('page=1&pageSize=30', some(23), 23);
      await refresh();
      expect(amounts(root)).toHaveLength(23);
      expect(button(root, 'Load more')).toBeUndefined();
      // The focus was on an entry, not on the button, and stays there.
      expect(focusedRow()).toContain('11.00');
    });

    it('offers to try again where the next entries should be', async () => {
      const { root, refresh } = await open('/transactions', 'page=1&pageSize=10', some(10), 12);
      click(root, 'Load more');
      await refresh();
      failWith(`${URL}?page=1&pageSize=20`, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(amounts(root)).toHaveLength(10);
      expect(
        root.querySelector('ft-booking-rows ~ ft-load-problem, div ~ ft-load-problem'),
      ).not.toBeNull();
      // Both ways read again, although the address stays the same.
      click(root, 'Load more');
      await refresh();
      answer('page=1&pageSize=20', some(12), 12);
      await refresh();
      expect(amounts(root)).toHaveLength(12);
      expect(root.querySelector('ft-load-problem')).toBeNull();
    });

    it('keeps the focus when the next entries cannot be read, and then goes to the first new one', async () => {
      const { root, refresh } = await open('/transactions', 'page=1&pageSize=10', some(10), 12);
      button(root, 'Load more')?.focus();
      click(root, 'Load more');
      await refresh();
      // The browser takes the focus from the button while it is disabled.
      blur();
      failWith(`${URL}?page=1&pageSize=20`, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(focused()).toBe('Retry');
      click(root, 'Retry');
      await refresh();
      answer('page=1&pageSize=20', some(12), 12);
      await refresh();
      expect(focusedRow()).toContain('11.00');
    });

    it('shows after Back from S05 as many entries as before, at the same place', async () => {
      const { root, refresh } = await open(
        '/transactions?type=in&page=2',
        'type=in&page=1&pageSize=20',
        some(15),
      );
      const scrolled = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
      vi.spyOn(window, 'scrollY', 'get').mockReturnValue(640);
      root.querySelectorAll<HTMLButtonElement>('button.pn-row')[12]?.click();
      await refresh();
      expect(url()).toBe('/transactions/b13');

      await TestBed.inject(BookingLink).leave('/transactions');
      await refresh();
      expect(url()).toBe('/transactions?type=in&page=2');
      answer('type=in&page=1&pageSize=20', some(15));
      await refresh();
      expect(scrolled).toHaveBeenCalledExactlyOnceWith({ top: 640, behavior: 'instant' });
      expect(focusedRow()).toContain('13.00');
    });

    it('keeps the focus on the page when the booking is gone after Back', async () => {
      const { root, refresh } = await open('/transactions', 'page=1&pageSize=10', some(2));
      vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
      root.querySelectorAll<HTMLButtonElement>('button.pn-row')[1]?.click();
      await refresh();
      await TestBed.inject(BookingLink).leave('/transactions');
      await refresh();
      answer('page=1&pageSize=10', some(1));
      await refresh();
      expect(count(root)).toBe('1 transaction');
      expect(document.activeElement).toBe(root.querySelector(LEVEL_1));
    });
  });

  describe('from 840 px', () => {
    beforeEach(() => (wide.matches = true));

    it('pages, with the page in the address', async () => {
      const { root, refresh } = await open(
        '/transactions?page=2',
        'page=2&pageSize=10',
        some(10, 11),
        23,
      );
      expect(amounts(root)[0]).toBe('11.00');
      expect(button(root, 'Load more')).toBeUndefined();
      const pages = root.querySelector('pn-pagination')!;
      expect(textOf(pages.querySelector('[aria-current="page"]'))).toBe('2');

      const next = pages.querySelector<HTMLButtonElement>('.pn-page-arrow:last-child')!;
      next.focus();
      next.click();
      await refresh();
      expect(url()).toBe('/transactions?page=3');
      answer('page=3&pageSize=10', some(3, 21), 23);
      await refresh();
      expect(amounts(root)).toEqual(['21.00', '22.00', '23.00']);
      // The arrow is disabled on the last page.
      expect(focusedRow()).toContain('21.00');

      click(root, '1');
      await refresh();
      expect(url()).toBe('/transactions');
      answer('page=1&pageSize=10', some(10), 23);
      await refresh();
    });

    it('shows everything up to the page once the window is narrow', async () => {
      const { root, refresh } = await open(
        '/transactions?page=2',
        'page=2&pageSize=10',
        some(2, 11),
        12,
      );
      wide.resize(false);
      await refresh();
      answer('page=1&pageSize=20', some(12));
      await refresh();
      expect(amounts(root)).toHaveLength(12);
      expect(root.querySelector('pn-pagination')).toBeNull();
    });
  });

  it('keeps the old list, marked as busy, while a filter loads, and says the new number', async () => {
    const { root, refresh } = await open('/transactions', 'page=1&pageSize=10', some(3));
    button(root, 'Paid in')?.focus();
    click(root, 'Paid in');
    await refresh();
    expect(amounts(root)).toHaveLength(3);
    expect(root.querySelector('.ft-booking-list')?.getAttribute('aria-busy')).toBe('true');
    answer('type=in&page=1&pageSize=10', some(1));
    await refresh();
    expect(amounts(root)).toHaveLength(1);
    expect(root.querySelector('.ft-booking-list')?.getAttribute('aria-busy')).toBeNull();
    expect(status(root)).toBe('1 transaction');
    expect(focused()).toBe('Paid in');
  });

  it('says when there is nothing yet', async () => {
    const { root } = await open('/transactions', 'page=1&pageSize=10', []);
    const empty = textOf(root.querySelector('pn-empty-state'));
    expect(empty).toContain('No transactions yet');
    expect(empty).toContain('Deposits and withdrawals of your savings goals appear here.');
    expect(count(root)).toBe('');
  });

  it('offers to reset the filters when only they find nothing', async () => {
    const { root, refresh } = await open('/transactions?type=in', 'type=in&page=1&pageSize=10', []);
    expect(textOf(root.querySelector('pn-empty-state'))).toContain('No results');
    button(root, 'Reset filters')?.focus();
    click(root, 'Reset filters');
    await refresh();
    expect(url()).toBe('/transactions');
    // Not “No transactions yet” before that is known, and the button is still there.
    expect(textOf(root.querySelector('pn-empty-state'))).toContain('No results');
    answer('page=1&pageSize=10', some(2));
    await refresh();
    expect(status(root)).toBe('2 transactions');
    // The button is gone.
    expect(focusedRow()).toContain('1.00');
  });

  it('previews the first page and leads to all of them', async () => {
    Page.preview = true;
    const { root } = await open('/transactions?page=3', 'page=1&pageSize=10', some(10), 11);
    expect(button(root, 'Load more')).toBeUndefined();
    click(root, 'Show all 11');
    expect(log).toEqual(['showAll']);
  });

  it('reads again when a deleted booking comes back', async () => {
    const { root, refresh } = await open('/transactions', 'page=1&pageSize=10', some(1));
    const restore = async (booking: BookingInfo) => {
      const restoring = TestBed.inject(BookingsService).restore('b2');
      await settle();
      http()
        .expectOne({ method: 'POST', url: '/api/bookings/b2/restore' })
        .flush({ booking, goals: [goalInfo()], events: [] });
      await restoring;
      await refresh();
    };
    const first = TestBed.inject(BookingsService).restore('b2');
    await answerCsrf();
    http()
      .expectOne({ method: 'POST', url: '/api/bookings/b2/restore' })
      .flush({ booking: bookingInfo({ householdId: 'other' }), goals: [], events: [] });
    await first;
    await refresh();
    http().expectNone(`${URL}?page=1&pageSize=10`);

    await restore(bookingInfo({ id: 'b2' }));
    answer('page=1&pageSize=10', some(2));
    await refresh();
    expect(count(root)).toBe('2 transactions');
  });

  it('tells the page when the API does not know something in the filter', async () => {
    const { root, refresh } = await openSignedIn('/transactions');
    failWith(`${URL}?page=1&pageSize=10`, 404, ErrorCode.NOT_FOUND);
    await settle();
    http().expectOne('/api/auth/me').flush(null, { status: 500, statusText: 'Error' });
    await refresh();
    expect(log).toEqual(['missing']);
    expect(textOf(root.querySelector('ft-load-problem'))).toContain('Back');
  });
});
