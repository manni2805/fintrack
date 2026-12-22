import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, type Routes } from '@angular/router';
import { ErrorCode, type MeResponse, type OverviewResponse } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import { GOAL_ID, NOW, bookingInfo } from '../../../testing/accounts';
import {
  PRIVATE_ID,
  SHARED_ID,
  answerRefresh,
  answerSwitch,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  depositMonths,
  emptyOverview,
  nothingShared,
  overviewInfo,
  ratesPerMonth,
  savedMonths,
} from '../../../testing/overview';
import {
  LEVEL_1,
  answerCsrf,
  click,
  failWith,
  http,
  me,
  openSignedIn,
  provideTestApp,
  settle,
  textOf,
} from '../../../testing/test-app';
import { SessionService } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';
import { HouseholdsService } from '../../core/households/households.service';
import { OverviewPage } from './overview-page';

/** Where the links of S01 lead; the spec only looks at the address. */
@Component({ template: '' })
class Elsewhere {}

const routes: Routes = [
  { path: '', pathMatch: 'full', component: OverviewPage },
  { path: '**', component: Elsewhere },
];
const urlOf = (householdId: string) => `/api/households/${householdId}/overview`;
const URL = urlOf(PRIVATE_ID);
const BOOKING_ID = bookingInfo().id;

describe('S01 overview', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ routes, overview: 'backend' }),
        { provide: CLOCK, useValue: () => NOW },
      ],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  async function open(overview: OverviewResponse = overviewInfo(), user = me({}, 'en')) {
    const page = await openSignedIn('/', null, user);
    http()
      .expectOne(urlOf(user.activeHouseholdId ?? ''))
      .flush(overview);
    await page.refresh();
    return page;
  }
  const section = (root: HTMLElement, title: string) =>
    [...root.querySelectorAll('section')].find((s) => textOf(s.querySelector('h2')) === title);
  const headings = (root: HTMLElement) => [...root.querySelectorAll('h2')].map(textOf);
  const rows = (element: Element | undefined) =>
    [...(element?.querySelectorAll('pn-list-row') ?? [])].map((row) =>
      ['.pn-row-title', '.pn-row-sub', '.pn-row-value'].map((c) => textOf(row.querySelector(c))),
    );
  const showAll = (element: Element | undefined) =>
    element?.querySelector<HTMLButtonElement>('pn-section-header button');
  const stats = (root: HTMLElement) =>
    [...root.querySelectorAll('pn-stat')].map((stat) =>
      ['.pn-stat-label', '.pn-stat-value', '.pn-stat-hint']
        .map((c) => textOf(stat.querySelector(c)))
        .join(' '),
    );
  const card = (root: HTMLElement) =>
    [...(root.querySelector('pn-card')?.children ?? [])].map(textOf).join(' ');
  const url = () => TestBed.inject(Router).url;

  it('shows the key figures of the active household', async () => {
    const { root } = await open();
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(textOf(root.querySelector('h1'))).toBe('Overview');
    expect(root.querySelector('ft-household-switcher button')?.getAttribute('aria-label')).toBe(
      'Private, switch household',
    );
    expect(headings(root)).toEqual(['Key figures', 'Goals coming due', 'Recent transactions']);
    expect(card(root)).toBe(
      'Total balance · All accounts €8,630.00 Oldest balance from 3 November',
    );
    expect(stats(root)).toEqual([
      'Saved €1,630.00 In 1 savings goal',
      'Paid in €45.00 Since 1 December',
    ]);
  });

  it('names the month of the deposits as the API says, not as the device thinks', async () => {
    const { root } = await open(overviewInfo({ paidIn: { month: '2026-11', totalCents: 0 } }));
    expect(stats(root)[1]).toBe('Paid in €0.00 Since 1 November');
  });

  it('formats in German, also large amounts', async () => {
    const big = 999_999_999;
    const { root } = await open(
      overviewInfo({
        balance: { totalCents: big, accountCount: 3, oldestUpdatedAt: '2025-11-03T09:00:00Z' },
        saved: { totalCents: big, goalCount: 5 },
        paidIn: { month: '2026-12', totalCents: big },
      }),
      me({}, 'de'),
    );
    expect(card(root)).toBe(
      'Gesamtsaldo · Alle Konten 9.999.999,99 € Ältester Stand vom 3. November 2025',
    );
    expect(stats(root)).toEqual([
      'Angespart 9.999.999,99 € In 5 Sparzielen',
      'Eingezahlt 9.999.999,99 € Seit 1. Dezember',
    ]);
  });

  it('shows the goals coming due and opens them', async () => {
    const { root, refresh } = await open();
    const goals = section(root, 'Goals coming due');
    expect(rows(goals)).toEqual([
      ['Urlaub Portugal', '30 December · 15 days left€1,630.00 of €2,400.00', '67%'],
    ]);
    expect(showAll(goals)?.getAttribute('aria-label')).toBe('Show all savings goals');
    goals?.querySelector<HTMLElement>('pn-list-row button')?.click();
    await refresh();
    expect(url()).toBe(`/goals/${GOAL_ID}`);
    expect(TestBed.inject(Router).lastSuccessfulNavigation()?.extras.state).toEqual({
      goalsUrl: '/',
    });
  });

  it('leads to all savings goals', async () => {
    const { root, refresh } = await open();
    showAll(section(root, 'Goals coming due'))?.click();
    await refresh();
    expect(url()).toBe('/goals');
  });

  it('shows the newest bookings with their goals and opens them', async () => {
    const { root, refresh } = await open();
    const recent = section(root, 'Recent transactions');
    expect(rows(recent)).toEqual([['Urlaub Portugal', '26 November · Deposit', '+ €10.00']]);
    expect(showAll(recent)?.getAttribute('aria-label')).toBe('Show all transactions');
    recent?.querySelector<HTMLElement>('pn-list-row button')?.click();
    await refresh();
    expect(url()).toBe(`/transactions/${BOOKING_ID}`);
  });

  it('leads to all transactions', async () => {
    const { root, refresh } = await open();
    showAll(section(root, 'Recent transactions'))?.click();
    await refresh();
    expect(url()).toBe('/transactions');
  });

  it('says that a section has no data yet, without “Show all”', async () => {
    const { root } = await open(overviewInfo({ goalsDue: [], recentBookings: [] }));
    expect(headings(root)).toEqual(['Key figures', 'Goals coming due', 'Recent transactions']);
    for (const title of ['Goals coming due', 'Recent transactions']) {
      expect(textOf(section(root, title)?.querySelector('p'))).toBe('No data yet');
      expect(showAll(section(root, title))).toBeNull();
    }
  });

  it('shows the further sections that the user switched on, after the others', async () => {
    const { root, refresh } = await open(
      overviewInfo({
        depositsPerMonth: depositMonths({ 5: [4_500, 0] }),
        savedOverTime: savedMonths([163_000]),
        ratesPerMonth: ratesPerMonth(),
      }),
    );
    expect(headings(root).slice(2)).toEqual([
      'Recent transactions',
      'Deposits per month',
      'Saved over time',
      'Savings rates per month',
    ]);
    section(root, 'Savings rates per month')
      ?.querySelector<HTMLElement>('pn-list-row button')
      ?.click();
    await refresh();
    expect(url()).toBe('/goals/g1');
  });

  it('leaves out what the user switched off', async () => {
    const { root } = await open(
      overviewInfo({
        sections: ['goalsDue', 'recentBookings'],
        balance: null,
        saved: null,
        paidIn: null,
      }),
    );
    expect(headings(root)).toEqual(['Goals coming due', 'Recent transactions']);
  });

  it('leaves out the total balance when the household does not share the accounts', async () => {
    const { root } = await open(overviewInfo({ balance: null }));
    expect(root.querySelector('pn-card')).toBeNull();
    expect(stats(root)).toHaveLength(2);
    expect(headings(root)).toEqual(['Key figures', 'Goals coming due', 'Recent transactions']);
  });

  it('shows only the total balance when the household does not share the goals', async () => {
    const { root } = await open(
      overviewInfo({ saved: null, paidIn: null, goalsDue: null, recentBookings: null }),
    );
    expect(headings(root)).toEqual(['Key figures']);
    expect(root.querySelector('pn-card')).not.toBeNull();
    expect(root.querySelector('pn-stat-group')).toBeNull();
  });

  it('says that the household shares nothing with the user', async () => {
    const { root } = await open(nothingShared);
    expect(headings(root)).toEqual([]);
    const empty = root.querySelector('pn-empty-state');
    expect(textOf(empty)).toBe(
      'Nothing shared with you yet The managers of this household decide what you can see.',
    );
    expect(empty?.querySelector('button')).toBeNull();
  });

  it('welcomes the user to a household without accounts', async () => {
    const { root } = await open(emptyOverview());
    expect(headings(root)).toEqual([]);
    expect(textOf(root.querySelector('pn-empty-state'))).toBe(
      'Welcome to FinTrack Add an account to see your total balance, and create your first savings goal. Add account',
    );
  });

  it('is busy until the overview is there', async () => {
    const { root, refresh } = await openSignedIn('/');
    expect(root.querySelector('[aria-busy="true"]')).not.toBeNull();
    http().expectOne(URL).flush(overviewInfo());
    await refresh();
    expect(root.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('says when it could not be read, and reads it again', async () => {
    const { root, refresh } = await openSignedIn('/');
    failWith(URL, 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    expect(textOf(root.querySelector('pn-banner'))).toContain('Retry');
    click(root, 'Retry');
    http().expectOne(URL).flush(overviewInfo());
    await refresh();
    expect(root.querySelector('pn-banner')).toBeNull();
    expect(headings(root)).toContain('Key figures');
  });

  it('keeps showing the overview offline, with the offline banner', async () => {
    const { root, refresh } = await open();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await refresh();
    expect(textOf(root.querySelector('pn-banner'))).toContain('You are offline');
    expect(headings(root)).toContain('Key figures');
  });

  it('reads the overview of the household the user switches to', async () => {
    const user = withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], PRIVATE_ID);
    const { root, refresh } = await open(overviewInfo(), user);
    const switching = TestBed.inject(HouseholdsService).switchTo(SHARED_ID);
    await answerCsrf();
    await answerSwitch(withHouseholds(user, [privateSummary(), sharedSummary()], SHARED_ID));
    await switching;
    http().expectOne(urlOf(SHARED_ID)).flush(nothingShared);
    await refresh();
    expect(textOf(root.querySelector('pn-empty-state'))).toContain('Nothing shared with you yet');
  });

  it('reads it again when the rights in the household change', async () => {
    const shared = (canEdit: boolean): MeResponse =>
      withHouseholds(me({}, 'en'), [sharedSummary({ role: 'member', canEdit })], SHARED_ID);
    const { refresh } = await open(overviewInfo(), shared(true));
    TestBed.inject(SessionService).updateMembership(SHARED_ID, { canEdit: false });
    await refresh();
    http().expectOne(urlOf(SHARED_ID)).flush(overviewInfo());
    await refresh();
  });

  it('says that a household is gone and reads the households again', async () => {
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    const { root } = await openSignedIn('/');
    failWith(URL, 404, ErrorCode.NOT_FOUND);
    await answerRefresh(me({}, 'en'));
    expect(toast).toHaveBeenCalledWith('This household is no longer available to you.', {
      tone: 'warning',
    });
    expect(root.querySelector('pn-empty-state')).toBeNull();
  });

  it('gives the booking that was opened the focus again after Back from S05', async () => {
    const { root, refresh } = await open();
    section(root, 'Recent transactions')?.querySelector<HTMLElement>('pn-list-row button')?.click();
    await refresh();
    TestBed.inject(Router).navigateByUrl('/', {
      state: { fromPage: true, opened: { id: BOOKING_ID, scrollY: 0 } },
    });
    await settle();
    http().expectOne(URL).flush(overviewInfo());
    await refresh();
    const row = section(root, 'Recent transactions')?.querySelector('pn-list-row button');
    expect(document.activeElement).toBe(row);
  });
});
