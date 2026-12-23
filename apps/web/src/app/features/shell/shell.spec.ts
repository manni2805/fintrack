import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode, type HouseholdSharing, type MeResponse } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane';
import { PN_ICON_PATHS } from '@manni2805/pane/core';
import { accountInfo, outdatedCash } from '../../../testing/accounts';
import {
  PRIVATE_ID,
  SHARED_ID,
  answerRefresh,
  answerSwitch,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import { loadPages } from '../../../testing/load-pages';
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
import { CLOCK } from '../../core/clock';
import { FakeWideQuery } from '../../../testing/wide-layout';
import { WIDE_LAYOUT_QUERY } from '../../core/layout/wide-layout';
import { FINTRACK_ICONS, provideFinTrackIcons } from '../../core/icons/fintrack-icons';
import { HouseholdsService } from '../../core/households/households.service';
import { OfflineCache } from '../../core/offline/offline-cache';
import { routes } from '../../app.routes';

describe('the tab bar on a phone', () => {
  /** jsdom lays out no phone, so this reads the rules; widths are measured in the browser. */
  it('takes side padding away in two steps, the narrowest last', () => {
    const stepsOf = (sheet: CSSStyleSheet) => {
      const steps: string[][] = [];
      for (const rule of sheet.cssRules) {
        if (!(rule instanceof CSSMediaRule)) continue;
        for (const inner of rule.cssRules) {
          if (!(inner instanceof CSSStyleRule)) continue;
          if (inner.selectorText !== '.pn-shell-tabs .pn-tab') continue;
          steps.push([rule.conditionText, inner.style.getPropertyValue('padding-inline')]);
          // Pane's smallest type stays: 11 px (caption).
          expect(inner.style.fontSize).toBe('');
        }
      }
      return steps;
    };
    // In a run of all specs the document holds the same style sheet more than once.
    const steps = [...document.styleSheets].map(stepsOf).find(({ length }) => length > 0);
    expect(steps).toEqual([
      ['(max-width: 400.98px)', 'var(--space-1)'],
      ['(max-width: 359.98px)', '1px'],
    ]);
  });
});

describe('shell, S14 More and the start page', () => {
  loadPages(routes, '', 'more', 'household', 'profile', 'settings', 'accounts');
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
  afterEach(() => http().verify());

  it('shows only the navigation entries whose pages exist', async () => {
    const { root } = await openSignedIn('/more');
    const labels = [
      ...root.querySelectorAll('.pn-tabbar button, .pn-sidebar button, .pn-sidebar a'),
    ].map((e) => textOf(e));
    expect(labels.some((l) => l.includes('More'))).toBe(true);
    expect(labels.some((l) => l.includes('Accounts'))).toBe(true);
    expect(labels.some((l) => l.includes('Settings'))).toBe(true);
    expect(labels.some((l) => l.includes('Household'))).toBe(true);
    expect(labels.findIndex((l) => l.includes('Savings goals'))).toBe(
      labels.findIndex((l) => l.includes('Accounts')) - 1,
    );
  });

  it('names the goals in full in the sidebar and in short in the tab bar, where room is scarce', async () => {
    const { root } = await openSignedIn('/more');
    const names = (bar: string) =>
      [...root.querySelectorAll(`${bar} button, ${bar} a`)]
        .map((entry) => textOf(entry))
        .filter((name) => /goals/i.test(name));
    expect(names('.pn-tabbar')).toEqual(['Goals']);
    expect(names('.pn-sidebar')).toEqual(['Savings goals']);
  });

  it('S14 shows the initials of the user, which are decorative', async () => {
    const { root } = await openSignedIn('/more');
    const avatar = root.querySelector('ft-more-page pn-list-row pn-avatar');
    expect(textOf(avatar)).toBe('TU');
    expect(avatar?.getAttribute('aria-hidden')).toBe('true');
  });

  it('has no text on the profile entry of the sidebar that its name does not contain', async () => {
    const { root } = await openSignedIn('/more');
    const entry = root.querySelector('.pn-sidebar button[aria-label="Profile"]');
    expect(entry).not.toBeNull();
    expect(textOf(entry)).toBe('');
  });

  describe('the tab “Tax exemption”', () => {
    const tabs = (root: HTMLElement) =>
      [...root.querySelectorAll('.pn-tabbar button')].map((tab) => textOf(tab));

    it('follows the accounts in the private household', async () => {
      const { root } = await openSignedIn('/more');
      expect(tabs(root)).toEqual(['Overview', 'Goals', 'Accounts', 'Tax exemption', 'More']);
    });

    it('is there for every member of a shared household that has it switched on', async () => {
      const summary = sharedSummary({ role: 'member', canEdit: false });
      const user = withHouseholds(me({}, 'en'), [summary], SHARED_ID);
      const { root } = await openSignedIn('/more', null, user);
      expect(tabs(root)).toContain('Tax exemption');
    });

    it('is missing in one that has it switched off, also for its admin', async () => {
      const user = withHouseholds(me({}, 'en'), [sharedSummary()], SHARED_ID, {
        shareExemption: false,
      });
      const { root } = await openSignedIn('/more', null, user);
      expect(tabs(root)).toEqual(['Overview', 'Goals', 'Accounts', 'More']);
    });
  });

  it.each([
    ['an admin', me({}, 'en')],
    [
      'a member who sees nothing',
      withHouseholds(me({}, 'en'), [sharedSummary({ role: 'member', canEdit: false })], SHARED_ID, {
        shareGoals: false,
        shareBalances: false,
      }),
    ],
  ])('lists Overview first for %s, on the phone and on the desktop', async (_, user) => {
    const { root } = await openSignedIn('/more', null, user);
    const first = (bar: string) => textOf(root.querySelector(`${bar} :is(button, a)`));
    expect(first('.pn-tabbar')).toContain('Overview');
    expect(first('.pn-sidebar-body')).toContain('Overview');
  });

  it('opens the overview from its tab and marks it there', async () => {
    const { root, refresh } = await openSignedIn('/more');
    const tab = () =>
      [...root.querySelectorAll<HTMLElement>('.pn-tabbar button')].find((b) =>
        textOf(b).includes('Overview'),
      );
    tab()?.click();
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/');
    expect(textOf(root.querySelector('h1'))).toBe('Overview');
    expect(tab()?.getAttribute('aria-current') ?? tab()?.getAttribute('aria-selected')).toMatch(
      /page|true/,
    );
  });

  it.each([
    ['S13', '/household', 'Household'],
    ['S15', '/profile', 'Profile'],
    ['S16', '/settings', 'Settings'],
  ])(
    '%s starts the navigation from 840 px (large title, no Back) and is a sub-page below',
    async (_, url, title) => {
      const wide = new FakeWideQuery(true);
      TestBed.overrideProvider(WIDE_LAYOUT_QUERY, { useValue: wide });
      const { root, refresh } = await openSignedIn(url);
      const back = () => root.querySelector('ft-page-header button[aria-label="Back"]');
      expect(textOf(root.querySelector('ft-page-header .pn-nav-largemode h1'))).toBe(title);
      expect(back()).toBeNull();
      expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);

      wide.resize(false);
      await refresh();
      expect(root.querySelector('ft-page-header .pn-nav-largemode')).toBeNull();
      expect(back()).not.toBeNull();
      // Back leads to More, which opened the page, not to the start page.
      (back() as HTMLButtonElement).click();
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/more');
      // What the page reads is not part of this test.
      http().match(() => true);
    },
  );

  it('marks the page again that was not left, and its tab works the next time', async () => {
    const { root, refresh } = await openSignedIn('/more');
    const current = () => textOf(root.querySelector('.pn-tabbar [aria-current="page"]'));
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    for (let times = 1; times <= 2; times++) {
      let answer: (left: boolean) => void = () => undefined;
      navigate.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      click(root.querySelector('.pn-tabbar')!, 'Accounts');
      await refresh();
      expect(navigate).toHaveBeenCalledTimes(times);
      answer(false);
      await refresh();
      expect(current()).toBe('More');
    }
  });

  it('puts the app mark first in the sidebar head, so the narrow rail shows the mark, not the name', async () => {
    const { root } = await openSignedIn('/more');
    const head = root.querySelector('.pn-sidebar-head');
    const first = head?.firstElementChild;
    expect(first?.tagName.toLowerCase()).toBe('ft-app-mark');
    // FinTrack's logo: the piggy bank on an accent tile, not the Pane mark.
    const logo = first?.querySelector('.ft-app-mark');
    expect(logo?.getAttribute('role')).toBe('img');
    expect(logo?.getAttribute('aria-label')).toBe('FinTrack');
    expect(logo?.querySelector('pn-icon svg')).not.toBeNull();
    expect(first?.querySelector('rect')).toBeNull();
    // The name follows for the expanded sidebar; the mark already names the app for screen readers.
    const name = head?.children[1];
    expect(textOf(name ?? null)).toBe('FinTrack');
    expect(name?.getAttribute('aria-hidden')).toBe('true');
  });

  it('has a house for the overview, people for the household and three lines for More', async () => {
    TestBed.configureTestingModule({ providers: [provideFinTrackIcons()] });
    const { root } = await openSignedIn('/more');
    const drawing = (box: Element | null | undefined) =>
      box?.querySelector('pn-icon path')?.getAttribute('d');
    const entry = (bar: string, name: string) =>
      [...root.querySelectorAll(bar + ' button')].find((e) => textOf(e).includes(name));
    expect(drawing(entry('.pn-tabbar', 'Overview'))).toBe(PN_ICON_PATHS.home);
    expect(drawing(entry('.pn-tabbar', 'More'))).toBe(PN_ICON_PATHS.menu);
    expect(drawing(entry('.pn-sidebar-body', 'Overview'))).toBe(PN_ICON_PATHS.home);
    expect(drawing(entry('.pn-sidebar-body', 'Household'))).toBe(FINTRACK_ICONS['users']);
    const row = [...root.querySelectorAll('pn-list-row')].find((e) =>
      textOf(e).includes('Household'),
    );
    expect(drawing(row)).toBe(FINTRACK_ICONS['users']);
  });

  it('opens the overview as the start page', async () => {
    const { root } = await openSignedIn('/');
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(textOf(root.querySelector('h1'))).toBe('Overview');
  });

  it('shows S14 More with exactly one h1 and rows for profile and settings', async () => {
    const { root } = await openSignedIn('/more');
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(textOf(root.querySelector('h1'))).toBe('More');
    const lists = [...root.querySelectorAll('pn-list')].map((l) => textOf(l));
    expect(lists[0]).toContain('Test User');
    expect(lists[0]).toContain('user@example.com');
    expect(lists[1]).toContain('Household');
    expect(lists[2]).toContain('Settings');
  });

  it('shows the active household with its name under Manage in S14 More', async () => {
    const user = withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], SHARED_ID);
    const { root } = await openSignedIn('/more', null, user);
    const row = [...root.querySelectorAll('pn-list-row')].find(
      (r) => textOf(r.querySelector('.pn-row-title')) === 'Household',
    );
    expect(textOf(row?.querySelector('.pn-row-value'))).toBe('Wir zwei');
  });

  describe('household switcher in the sidebar (B17)', () => {
    const user = () =>
      withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], PRIVATE_ID);
    const sheetRows = () => [
      ...document.querySelectorAll<HTMLElement>('[role="dialog"] pn-list-row'),
    ];
    const trigger = (root: HTMLElement) =>
      root.querySelector<HTMLButtonElement>('.ft-household-switcher-sidebar > button');
    /** Opens B17, which reads the list with member counts again. */
    const openSwitcher = async (root: HTMLElement, refresh: () => Promise<void>) => {
      trigger(root)?.click();
      await refresh();
      http().expectOne('/api/households').flush([privateSummary(), sharedSummary()]);
      await refresh();
    };

    it('shows the active household with the member counts of GET /api/households', async () => {
      const { root, refresh } = await openSignedIn('/more', null, user());
      expect(textOf(trigger(root))).toBe('Private');
      await openSwitcher(root, refresh);
      expect(sheetRows().map((r) => textOf(r.querySelector('.pn-row-sub')))).toEqual([
        'Only for you',
        '2 members · Manager',
      ]);
    });

    it('switches the active household and clears the offline cache', async () => {
      const { root, refresh } = await openSignedIn('/more', null, user());
      const clear = vi.spyOn(TestBed.inject(OfflineCache), 'clear');
      await openSwitcher(root, refresh);
      sheetRows()[1]?.querySelector('button')?.click();
      await answerCsrf();
      await answerSwitch(
        withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], SHARED_ID),
      );
      await refresh();
      expect(clear).toHaveBeenCalled();
      expect(textOf(trigger(root))).toBe('Wir zwei');
    });

    it('says so and reads the households again when the household is gone (404)', async () => {
      const { root, refresh } = await openSignedIn('/more', null, user());
      const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
      await openSwitcher(root, refresh);
      sheetRows()[1]?.querySelector('button')?.click();
      await answerCsrf();
      failWith({ method: 'PATCH', url: '/api/me/preferences' }, 404, ErrorCode.NOT_FOUND);
      await settle();
      http()
        .expectOne('/api/auth/me')
        .flush(withHouseholds(me({}, 'en'), [privateSummary()]));
      await settle();
      http().expectOne('/api/households').flush([privateSummary()]);
      await refresh();
      expect(toast).toHaveBeenCalledWith('This household is no longer available to you.', {
        tone: 'warning',
      });
      expect(textOf(trigger(root))).toBe('Private');
    });

    it('opens B18 from "Create household"', async () => {
      const { root, refresh } = await openSignedIn('/more', null, user());
      await openSwitcher(root, refresh);
      const create = [
        ...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
      ].find((b) => textOf(b) === 'Create household');
      create?.click();
      await refresh();
      expect(document.querySelector('.pn-sheet input[name="name"]')).not.toBeNull();
      document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
    });
  });
});

describe('the Accounts tab of the shell', () => {
  const accountsOf = (id: string) => `/api/households/${id}/accounts`;
  const households = (sharing: Partial<HouseholdSharing> = {}) =>
    withHouseholds(
      me({}, 'en'),
      [privateSummary(), sharedSummary({ role: 'member', canEdit: false })],
      SHARED_ID,
      sharing,
    );
  const summaries = [privateSummary(), sharedSummary({ role: 'member', canEdit: false })];
  /** The entry in the tab bar and in the sidebar: label and badge. */
  const entries = (root: HTMLElement) =>
    ['.pn-tabbar button', '.pn-sidebar button']
      .map((selector) =>
        [...root.querySelectorAll(selector)].find((e) => textOf(e).includes('Accounts')),
      )
      .map((e) => (e ? textOf(e.querySelector('.pn-tab-count, .pn-sidebar-badge')) : null));

  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ routes, accounts: 'backend' }),
        { provide: CLOCK, useValue: () => new Date('2026-12-15T10:00:00.000Z') },
      ],
    }),
  );
  afterEach(() => http().verify());

  it('counts the accounts that need a check, in the tab bar and the sidebar', async () => {
    const { root, refresh } = await openSignedIn('/more');
    expect(entries(root)).toEqual(['', '']);
    http()
      .expectOne(accountsOf(PRIVATE_ID))
      .flush([accountInfo(), outdatedCash(), outdatedCash({ id: 'other' })]);
    await refresh();
    expect(entries(root)).toEqual(['2', '2']);
  });

  it('has no badge while every balance is up to date', async () => {
    const { root, refresh } = await openSignedIn('/more');
    http().expectOne(accountsOf(PRIVATE_ID)).flush([accountInfo()]);
    await refresh();
    expect(root.querySelector('.pn-tab-count, .pn-sidebar-badge')).toBeNull();
  });

  it('opens S06 without asking for the list a second time', async () => {
    const { root, refresh } = await openSignedIn('/more');
    click(root.querySelector<HTMLElement>('.pn-tabbar')!, 'Accounts');
    await refresh();
    http().expectOne(accountsOf(PRIVATE_ID)).flush([accountInfo()]);
    await refresh();
    expect(textOf(root.querySelector('h1'))).toBe('Accounts');
  });

  it('is missing for a member who cannot see the accounts, without asking for them', async () => {
    const { root } = await openSignedIn('/more', null, households({ shareBalances: false }));
    expect(entries(root)).toEqual([null, null]);
    http().expectNone(accountsOf(SHARED_ID));
  });

  it('stays alone for a member who cannot see the savings goals', async () => {
    const { root } = await openSignedIn('/more', null, households({ shareGoals: false }));
    http().expectOne(accountsOf(SHARED_ID)).flush([]);
    expect(textOf(root.querySelector('.pn-tabbar'))).not.toContain('Goals');
    expect(textOf(root.querySelector('.pn-sidebar'))).not.toContain('Savings goals');
  });

  it('is there for a member at once, before the list has arrived', async () => {
    const { root, refresh } = await openSignedIn('/more', null, households());
    expect(entries(root)).toEqual(['', '']);
    http()
      .expectOne(accountsOf(SHARED_ID))
      .flush([outdatedCash({ householdId: SHARED_ID })]);
    await refresh();
    expect(entries(root)).toEqual(['1', '1']);
  });

  it('goes when the balances were hidden meanwhile, and asks no second time (404)', async () => {
    const { root, refresh } = await openSignedIn('/more', null, households());
    failWith(accountsOf(SHARED_ID), 404, ErrorCode.NOT_FOUND);
    await answerRefresh(households({ shareBalances: false }), summaries);
    await refresh();
    expect(entries(root)).toEqual([null, null]);
    http().expectNone(accountsOf(SHARED_ID));
  });

  it('does not ask in a circle when the API refuses what the rights allow', async () => {
    const { root, refresh } = await openSignedIn('/more', null, households());
    failWith(accountsOf(SHARED_ID), 404, ErrorCode.NOT_FOUND);
    await answerRefresh(households(), summaries);
    await refresh();
    expect(entries(root)).toEqual([null, null]);
    http().expectNone(accountsOf(SHARED_ID));
  });

  it('comes with the list when the user gets the right', async () => {
    const { root, refresh } = await openSignedIn(
      '/more',
      null,
      households({ shareBalances: false }),
    );
    const refreshing = TestBed.inject(HouseholdsService).refresh();
    await answerRefresh(households(), summaries);
    await refreshing;
    await refresh();
    http()
      .expectOne(accountsOf(SHARED_ID))
      .flush([outdatedCash({ householdId: SHARED_ID })]);
    await refresh();
    expect(entries(root)).toEqual(['1', '1']);
  });

  it('follows a switch to a household without the balances and back', async () => {
    const { root, refresh } = await openSignedIn('/more');
    http().expectOne(accountsOf(PRIVATE_ID)).flush([outdatedCash()]);
    const switchTo = async (id: string, after: MeResponse) => {
      const switching = TestBed.inject(HouseholdsService).switchTo(id);
      // The CSRF token is fetched for the first change only.
      await settle();
      for (const request of http().match('/api/auth/csrf')) request.flush({ csrfToken: 'csrf-1' });
      await settle();
      await answerSwitch(after);
      await switching;
      await refresh();
    };
    await switchTo(SHARED_ID, households({ shareBalances: false }));
    expect(entries(root)).toEqual([null, null]);
    await switchTo(PRIVATE_ID, withHouseholds(me({}, 'en'), summaries, PRIVATE_ID));
    http().expectOne(accountsOf(PRIVATE_ID)).flush([outdatedCash()]);
    await refresh();
    expect(entries(root)).toEqual(['1', '1']);
  });
});
