import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Routes } from '@angular/router';
import type { HouseholdSharing, MeResponse, OverviewResponse } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import { NOW, accountInfo, bookingInfo, goalInfo, outdatedCash } from '../../../testing/accounts';
import { PRIVATE_ID, SHARED_ID, sharedSummary, withHouseholds } from '../../../testing/households';
import {
  emptyOverview,
  everythingOff,
  nothingShared,
  overviewInfo,
} from '../../../testing/overview';
import {
  answerCsrf,
  button,
  choose,
  click,
  http,
  me,
  openSignedIn,
  provideTestApp,
  settle,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { BookingsService } from '../../core/bookings/bookings.service';
import { CLOCK } from '../../core/clock';
import { OverviewPage } from './overview-page';

@Component({ template: '' })
class Elsewhere {}

const routes: Routes = [
  { path: '', pathMatch: 'full', component: OverviewPage },
  { path: '**', component: Elsewhere },
];
const urlOf = (householdId: string) => `/api/households/${householdId}/overview`;
const URL = urlOf(PRIVATE_ID);
const portugal = goalInfo();

const facts = overviewInfo().facts;
const member = (canEdit: boolean, sharing: Partial<HouseholdSharing> = {}): MeResponse =>
  withHouseholds(me({}, 'en'), [sharedSummary({ role: 'member', canEdit })], SHARED_ID, sharing);

describe('S01 overview: actions', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ routes, accounts: [accountInfo()], overview: 'backend' }),
        { provide: CLOCK, useValue: () => NOW },
      ],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.querySelectorAll('.pn-layer').forEach((layer) => layer.remove());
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
  const more = (root: HTMLElement) =>
    root.querySelector<HTMLButtonElement>('button[aria-label="More actions"]');
  const menu = async (root: HTMLElement, refresh: () => Promise<void>) => {
    more(root)?.click();
    await refresh();
    return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  };
  const choice = async (root: HTMLElement, refresh: () => Promise<void>, label: string) => {
    (await menu(root, refresh)).find((item) => textOf(item) === label)?.click();
    await refresh();
  };
  /** The open sheet; one that is leaving is inert. */
  const sheet = () =>
    document.body.querySelector<HTMLElement>('.pn-layer:not([inert]) .pn-sheet') ?? undefined;

  describe('“More actions”', () => {
    it.each<[string, OverviewResponse, MeResponse, string[]]>([
      [
        'everything to an admin',
        overviewInfo(),
        me({}, 'en'),
        ['Deposit', 'Withdraw', 'Create savings goal', 'Add account'],
      ],
      [
        'no withdrawal while nothing is saved',
        overviewInfo({ facts: { ...facts, hasSavings: false } }),
        me({}, 'en'),
        ['Deposit', 'Create savings goal', 'Add account'],
      ],
      [
        'no booking without a goal',
        overviewInfo({ facts: { ...facts, goalCount: 0, hasSavings: false } }),
        me({}, 'en'),
        ['Create savings goal', 'Add account'],
      ],
      [
        'booking only, where the accounts are not shared',
        overviewInfo({ facts: { ...facts, accountCount: null }, balance: null }),
        member(true, { shareBalances: false }),
        ['Deposit', 'Withdraw'],
      ],
      [
        'accounts only, where the goals are not shared',
        overviewInfo({
          facts: { accountCount: 2, goalCount: null, hasSavings: null },
          saved: null,
          paidIn: null,
          goalsDue: null,
          recentBookings: null,
        }),
        member(true, { shareGoals: false }),
        ['Add account'],
      ],
      [
        'the same to a user who switched the key figures off',
        everythingOff(),
        me({}, 'en'),
        ['Deposit', 'Withdraw', 'Create savings goal', 'Add account'],
      ],
    ])('offers %s', async (_, overview, user, items) => {
      const { root, refresh } = await open(overview, user);
      expect((await menu(root, refresh)).map(textOf)).toEqual(items);
    });

    it('offers no booking offline, as S03 does; the banner says why', async () => {
      const { root, refresh } = await open();
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      await refresh();
      const items = await menu(root, refresh);
      const disabled = items.filter((item) => (item as HTMLButtonElement).disabled).map(textOf);
      expect(disabled).toEqual(['Deposit', 'Withdraw']);
      expect(textOf(root.querySelector('pn-banner'))).toContain('You are offline');
    });

    it.each<[string, OverviewResponse]>([
      ['the welcome', emptyOverview()],
      ['the welcome with every section off', { ...everythingOff(), facts: emptyOverview().facts }],
      ['“nothing shared”', nothingShared],
    ])('is missing beside %s, which says what to do', async (_, overview) => {
      const { root } = await open(overview);
      expect(root.querySelector('pn-empty-state')).not.toBeNull();
      expect(more(root)).toBeNull();
    });

    it('is missing when it would be empty', async () => {
      const { root } = await open(overviewInfo(), member(false));
      expect(more(root)).toBeNull();
    });

    it('opens B03 without a goal, and the overview follows the booking', async () => {
      const { root, refresh } = await open();
      await choice(root, refresh, 'Deposit');
      http().expectOne(`/api/households/${PRIVATE_ID}/goals`).flush([portugal]);
      await refresh();
      expect(textOf(sheet()?.querySelector('h2'))).toBe('Deposit');
      choose(sheet()!, 'Savings goal', 'Urlaub Portugal');
      typeInto(sheet()!, 'amount', '5');
      await refresh();
      click(sheet()!, 'Save deposit');
      await answerCsrf();
      http()
        .expectOne({ method: 'POST', url: `/api/households/${PRIVATE_ID}/bookings` })
        .flush({
          booking: bookingInfo({ amountCents: 500 }),
          goals: [{ ...portugal, savedCents: 163_500 }],
          events: [],
        });
      await refresh();
      http()
        .expectOne(URL)
        .flush(overviewInfo({ saved: { totalCents: 163_500, goalCount: 1 } }));
      await refresh();
      expect(textOf(root.querySelector('pn-stat'))).toContain('€1,635.00');
    });

    it('congratulates with B08 when the deposit reaches the goal', async () => {
      const { root, refresh } = await open();
      await choice(root, refresh, 'Deposit');
      http().expectOne(`/api/households/${PRIVATE_ID}/goals`).flush([portugal]);
      await refresh();
      choose(sheet()!, 'Savings goal', 'Urlaub Portugal');
      typeInto(sheet()!, 'amount', '770');
      await refresh();
      click(sheet()!, 'Save deposit');
      await answerCsrf();
      const reached = { ...portugal, savedCents: portugal.targetCents };
      http()
        .expectOne({ method: 'POST', url: `/api/households/${PRIVATE_ID}/bookings` })
        .flush({
          booking: bookingInfo({ amountCents: 77_000 }),
          goals: [reached],
          events: [{ type: 'goalReached', goalId: portugal.id, cycleNo: 1 }],
        });
      await refresh();
      http().expectOne(URL).flush(overviewInfo());
      await vi.waitFor(() => expect(textOf(sheet()?.querySelector('h2'))).toBe('Goal reached'));
      expect(textOf(sheet())).toContain('Urlaub Portugal');
    });

    it('opens B04 as a withdrawal', async () => {
      const { root, refresh } = await open();
      await choice(root, refresh, 'Withdraw');
      http().expectOne(`/api/households/${PRIVATE_ID}/goals`).flush([portugal]);
      await refresh();
      expect(textOf(sheet()?.querySelector('h2'))).toBe('Withdraw');
    });

    it('opens B01 and reads the overview again when it closes', async () => {
      const { root, refresh } = await open();
      await choice(root, refresh, 'Create savings goal');
      expect(textOf(sheet()?.querySelector('h2'))).toBe('Create savings goal');
      sheet()?.querySelector<HTMLElement>('[aria-label="Close"]')?.click();
      await refresh();
      http().expectOne(URL).flush(overviewInfo());
    });

    it('opens B09 and reads the overview again after an account was added', async () => {
      const { root, refresh } = await open();
      await choice(root, refresh, 'Add account');
      await addAccount(refresh);
      http().expectOne(URL).flush(overviewInfo());
    });
  });

  async function addAccount(refresh: () => Promise<void>): Promise<void> {
    typeInto(sheet()!, 'name', 'Spardose');
    click(sheet()!, 'Add account');
    await answerCsrf();
    http()
      .expectOne({ method: 'POST', url: `/api/households/${PRIVATE_ID}/accounts` })
      .flush(outdatedCash());
    await refresh();
  }

  describe('the welcome of an empty household', () => {
    it('adds the first account, and the overview follows', async () => {
      const { root, refresh } = await open(emptyOverview());
      const action = button(root.querySelector('pn-empty-state')!, 'Add account');
      expect(action?.getAttribute('aria-haspopup')).toBe('dialog');
      action?.click();
      await refresh();
      await addAccount(refresh);
      http().expectOne(URL).flush(overviewInfo());
      await refresh();
      expect(root.querySelector('pn-empty-state')).toBeNull();
    });

    it('has no action for a member who may not add accounts', async () => {
      const { root } = await open(emptyOverview(), member(false));
      expect(textOf(root.querySelector('pn-empty-state'))).toContain('Welcome to FinTrack');
      expect(root.querySelector('pn-empty-state button')).toBeNull();
    });
  });

  it('reads the overview again when “Undo” brings a booking back', async () => {
    vi.spyOn(TestBed.inject(PnToast), 'show');
    const { refresh } = await open();
    const restoring = TestBed.inject(BookingsService).restore(bookingInfo().id);
    await answerCsrf();
    http()
      .expectOne({ method: 'POST', url: `/api/bookings/${bookingInfo().id}/restore` })
      .flush({ booking: bookingInfo(), goals: [portugal], events: [] });
    await restoring;
    await settle();
    http().expectOne(URL).flush(overviewInfo());
    await refresh();
  });
});
