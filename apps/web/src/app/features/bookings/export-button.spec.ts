import { TestBed } from '@angular/core/testing';
import type { BookingInfo, GoalInfo } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import { GOAL_ID, NOW, SAVINGS_ID, accountInfo, goalInfo } from '../../../testing/accounts';
import { openList, someBookings } from '../../../testing/booking-list';
import { cycleInfo, rateInfo } from '../../../testing/goals';
import { PRIVATE_ID } from '../../../testing/households';
import {
  click,
  http,
  me,
  openSignedIn,
  provideTestApp,
  settle,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { CLOCK } from '../../core/clock';
import { COARSE_POINTER } from './file-delivery';

const LIST = `/api/households/${PRIVATE_ID}/bookings`;
const EXPORT = `${LIST}/export`;
const ENDED = '0193c000-0000-7000-8000-0000000000c3';
const GOAL = `/api/goals/${GOAL_ID}`;

describe('the export icon of S08 and S04', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({
          routes,
          accounts: [accountInfo()],
          years: 'backend',
          rates: [rateInfo(), rateInfo({ id: ENDED, amountCents: 2_000, status: 'ended' })],
        }),
        { provide: CLOCK, useValue: () => NOW },
        { provide: COARSE_POINTER, useValue: false },
      ],
    });
    Object.defineProperty(URL, 'createObjectURL', { value: () => 'blob:x', configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: () => undefined, configurable: true });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  const icons = (root: HTMLElement) =>
    [...root.querySelectorAll('ft-page-header pn-icon-group button')].map((icon) =>
      icon.getAttribute('aria-label'),
    );
  const exportIcon = (root: HTMLElement) =>
    root.querySelector<HTMLButtonElement>('ft-page-header button[aria-label="Export"]');
  const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet');
  /** The rows of the summary of B11. */
  const summary = () => [
    ...[...(sheet()?.querySelectorAll('pn-list-row') ?? [])].map((row) =>
      ['.pn-row-title', '.pn-row-value'].map((part) => textOf(row.querySelector(part))).join(': '),
    ),
  ];

  /** Answers the count of B11 and checks what it asked for. */
  async function answerCount(refresh: () => Promise<void>, params: string, total = 2) {
    const request = http().expectOne(
      ({ url, params: sent }) => url === LIST && sent.get('pageSize') === '1',
    );
    expect(request.request.params.toString()).toBe(params);
    request.flush({ items: [], total, page: 1, pageSize: 1 });
    await refresh();
  }

  describe('S08', () => {
    it('sits next to the bell and opens B11 with the filters of the page', async () => {
      const { root, refresh } = await openList(
        `?year=2026&month=12&accountId=${SAVINGS_ID}&goalId=${GOAL_ID}&type=in`,
        `year=2026&month=12&accountId=${SAVINGS_ID}&goalId=${GOAL_ID}&type=in&`,
        someBookings(2),
      );
      expect(icons(root)).toEqual(['Notifications', 'Export']);
      expect(exportIcon(root)?.getAttribute('aria-haspopup')).toBe('dialog');
      exportIcon(root)?.click();
      await refresh();
      expect(textOf(sheet()?.querySelector('.pn-sheet-title'))).toBe('Export transactions');
      await answerCount(
        refresh,
        `year=2026&month=12&accountId=${SAVINGS_ID}&goalId=${GOAL_ID}&type=in&page=1&pageSize=1`,
      );
      expect(summary()).toEqual([
        'Year: 2026',
        'Month: December',
        'Account: Tagesgeld Urlaub',
        'Savings goal: Urlaub Portugal',
        'Type: Paid in',
      ]);
    });

    it('takes the savings rates along, named as in the filter', async () => {
      const chosen = `rateId=${rateInfo().id}&rateId=${ENDED}&`;
      const { root, refresh } = await openList(
        `?rate=${rateInfo().id}&rate=${ENDED}`,
        chosen,
        someBookings(2),
      );
      exportIcon(root)?.click();
      await refresh();
      await answerCount(refresh, `${chosen}page=1&pageSize=1`);
      expect(summary()).toEqual([
        'Year: All',
        'Month: All',
        'Savings rate: Urlaub Portugal · €45.00 monthly, Urlaub Portugal · €20.00 monthly · Ended',
      ]);
      click(sheet()!, 'Download');
      await refresh();
      const { request } = http().expectOne(({ url }) => url === EXPORT);
      expect(request.params.getAll('rateId')).toEqual([rateInfo().id, ENDED]);
    });

    it('is not there without any transaction, like the filters', async () => {
      const { root } = await openList('', '', [], { years: [] });
      expect(icons(root)).toEqual(['Notifications']);
    });

    it('says that the file is ready, with the focus back on the icon', async () => {
      const { root, refresh } = await openList('', '', someBookings(2));
      const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
      exportIcon(root)?.focus();
      exportIcon(root)?.click();
      await refresh();
      await answerCount(refresh, 'page=1&pageSize=1');
      expect(sheet()?.contains(document.activeElement)).toBe(true);
      click(sheet()!, 'Download');
      await refresh();
      http()
        .expectOne(({ url }) => url === EXPORT)
        .flush(new Blob(['%PDF'], { type: 'application/pdf' }));
      await refresh();
      expect(toast).toHaveBeenCalledWith('Export ready', { tone: 'success' });
      await vi.waitFor(() => expect(document.activeElement).toBe(exportIcon(root)));
    });

    it('gets the focus back when B11 is closed without a file', async () => {
      const { root, refresh } = await openList('', '', someBookings(2));
      exportIcon(root)?.focus();
      exportIcon(root)?.click();
      await refresh();
      await answerCount(refresh, 'page=1&pageSize=1');
      sheet()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await refresh();
      await vi.waitFor(() => expect(document.activeElement).toBe(exportIcon(root)));
      http().expectNone(({ url }) => url === EXPORT);
    });

    it('is disabled offline, where the banner of the page says why', async () => {
      const { root, refresh } = await openList('', '', someBookings(1));
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      await refresh();
      const icon = exportIcon(root);
      expect(icon?.disabled).toBe(true);
      const hint = root.querySelector(`#${icon?.getAttribute('aria-describedby')}`);
      expect(textOf(hint)).toMatch(
        /^As of: today, .+ You can make changes again once you are online\.$/,
      );
    });
  });

  describe('S04', () => {
    const yearly = goalInfo({ repeatRule: { type: 'yearly' }, cycleNo: 3 });

    async function openGoalList(goal: GoalInfo, query: string, sent: string, items: BookingInfo[]) {
      const page = await openSignedIn(`/goals/${GOAL_ID}/transactions${query}`, null, me({}, 'en'));
      http().expectOne({ method: 'GET', url: GOAL }).flush(goal);
      await settle();
      if (goal.cycleNo > 1) {
        http()
          .expectOne(`${GOAL}/cycles`)
          .flush([cycleInfo({ cycleNo: 2 }), cycleInfo({ cycleNo: 1 })]);
      }
      await settle();
      await page.refresh();
      http()
        .expectOne(`${LIST}?goalId=${GOAL_ID}&${sent}pageSize=10`)
        .flush({ items, total: items.length, page: 1, pageSize: 10 });
      await page.refresh();
      return page;
    }

    it('has the bell and “Export”, which exports every cycle of the goal', async () => {
      const { root, refresh } = await openGoalList(
        yearly,
        '?type=out',
        'cycleNo=3&type=out&page=1&',
        someBookings(1),
      );
      expect(icons(root)).toEqual(['Notifications', 'Export']);
      exportIcon(root)?.click();
      await refresh();
      await answerCount(refresh, `goalId=${GOAL_ID}&type=out&page=1&pageSize=1`);
      expect(summary()).toEqual(['Savings goal: Urlaub Portugal', 'Type: Paid out']);
    });

    it('exports the cycle that is open', async () => {
      const { root, refresh } = await openGoalList(yearly, '?cycle=2', 'cycleNo=2&page=1&', [
        ...someBookings(1),
      ]);
      exportIcon(root)?.click();
      await refresh();
      await answerCount(refresh, `goalId=${GOAL_ID}&cycleNo=2&page=1&pageSize=1`);
      expect(summary()).toEqual(['Savings goal: Urlaub Portugal', 'Cycle: 2']);
    });

    it('has only the bell for a goal without transactions', async () => {
      const { root } = await openGoalList(goalInfo(), '', 'page=1&', []);
      expect(icons(root)).toEqual(['Notifications']);
    });

    it('is disabled offline, where the banner of the page says why', async () => {
      const { root, refresh } = await openGoalList(goalInfo(), '', 'page=1&', someBookings(1));
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      await refresh();
      const icon = exportIcon(root);
      expect(icon?.disabled).toBe(true);
      const hint = root.querySelector(`#${icon?.getAttribute('aria-describedby')}`);
      expect(textOf(hint)).toMatch(
        /^As of: today, .+ You can make changes again once you are online\.$/,
      );
    });
  });
});
