import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { type AccountInfo, ErrorCode, type GoalInfo, type MeResponse } from '@fintrack/shared';
import { PnDialog, PnToast } from '@manni2805/pane';
import {
  NOW,
  CASH_ID,
  GOAL_ID,
  SAVINGS_ID,
  accountInfo,
  answerAccountParts,
  bookingInfo,
  goalInfo,
  openAccount,
  outdatedCash,
} from '../../../testing/accounts';
import { answerBooking } from '../../../testing/bookings';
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
  button,
  click,
  failWith,
  http,
  me,
  menuInPlace,
  openSignedIn,
  provideTestApp,
  settle,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { FakeWideQuery } from '../../../testing/wide-layout';
import { BookingsService } from '../../core/bookings/bookings.service';
import { CLOCK } from '../../core/clock';
import { WIDE_LAYOUT_QUERY } from '../../core/layout/wide-layout';
import { SessionService } from '../../core/auth/session.service';
import { routes } from '../../app.routes';
import { NotificationHistory } from '../notifications/notification-history';

const URL = `/api/accounts/${SAVINGS_ID}`;

/** The active household is shared; the user is a member who cannot see its goals. */
const withoutGoals = () =>
  withHouseholds(
    me({}, 'en'),
    [privateSummary(), sharedSummary({ role: 'member', canEdit: false })],
    SHARED_ID,
    { shareGoals: false },
  );

describe('S07 account', () => {
  loadPages(routes, 'accounts', 'accounts/:id', 'transactions/:id', 'notifications', 'more');
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [...provideTestApp({ routes }), { provide: CLOCK, useValue: () => NOW }],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
    document.body.querySelectorAll('.pn-dialog').forEach((e) => e.remove());
  });

  const section = (root: HTMLElement, title: string) =>
    [...root.querySelectorAll('section')].find((s) => textOf(s.querySelector('h2')) === title);
  const rowTexts = (element: Element | undefined) =>
    [...(element?.querySelectorAll('pn-list-row') ?? [])].map((row) =>
      ['.pn-row-title', '.pn-row-sub', '.pn-row-value'].map((c) => textOf(row.querySelector(c))),
    );

  it('shows the balance, when it was changed, and the details', async () => {
    const { root } = await openAccount(accountInfo());
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(textOf(root.querySelector(LEVEL_1))).toBe('Tagesgeld Urlaub');
    expect(textOf(root.querySelector('.pn-stat-value'))).toBe('€8,450.00');
    expect(textOf(root.querySelector('.pn-stat-hint'))).toBe('Last changed: 10 December');
    expect(rowTexts(section(root, 'Details'))).toEqual([
      ['Account type', '', 'Savings account'],
      ['Bank', '', 'ING'],
    ]);
    expect(root.querySelector('pn-banner')).toBeNull();
  });

  it.each([true, false])('keeps Back, as a sub-page (from 840 px: %s)', async (wide) => {
    TestBed.overrideProvider(WIDE_LAYOUT_QUERY, { useValue: new FakeWideQuery(wide) });
    const { root } = await openAccount(accountInfo());
    expect(root.querySelector('.ft-bar-large')).toBeNull();
    expect(root.querySelector('button[aria-label="Back"]')).not.toBeNull();
  });

  it('leads Back to the notifications when one of them opened it (S18)', async () => {
    const { root, refresh } = await openSignedIn('/notifications');
    const router = TestBed.inject(Router);
    await TestBed.inject(NotificationHistory).openAccount(accountInfo().id);
    await refresh();
    http().expectOne(`/api/accounts/${accountInfo().id}`).flush(accountInfo());
    await settle();
    answerAccountParts(accountInfo());
    await refresh();
    root.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click();
    await refresh();
    expect(router.url).toBe('/notifications');
  });

  it('opens the tooltip of “More actions” into the window', async () => {
    const { root } = await openAccount(accountInfo());
    expect(root.querySelector('ft-page-header pn-icon-group .pn-tip-start')).not.toBeNull();
  });

  it('asks to check a balance that was not changed for more than 30 days', async () => {
    const { root } = await openAccount(outdatedCash());
    const banner = root.querySelector('pn-banner');
    expect(banner?.classList).toContain('pn-banner-warning');
    expect(textOf(banner)).toContain('Check balance');
    expect(textOf(banner)).toContain('not been changed for more than 30 days');
    // Cash has no bank.
    expect(rowTexts(section(root, 'Details'))).toEqual([['Account type', '', 'Cash']]);
  });

  it('shows the goals on the account, which open S03, and its last bookings', async () => {
    const { root } = await openAccount(accountInfo(), {
      goals: [goalInfo()],
      bookings: [
        bookingInfo({ source: 'rate' }),
        bookingInfo({ id: 'b2', type: 'out', amountCents: 4_500, bookingDate: '2026-11-01' }),
      ],
    });
    expect(rowTexts(section(root, 'Savings goals using this account'))).toEqual([
      ['Urlaub Portugal', '€1,630.00 of €2,400.00', ''],
    ]);
    expect(rowTexts(section(root, 'Recent transactions'))).toEqual([
      ['Urlaub Portugal', '26 November · Savings rate · Deposit', '+ €10.00'],
      ['Urlaub Portugal', '1 November · Withdrawal', '− €45.00'],
    ]);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    root.querySelector<HTMLButtonElement>('button.pn-row')?.click();
    expect(navigate).toHaveBeenCalledWith(`/goals/${GOAL_ID}`);
  });

  it('leads to all transactions of the account once there are some', async () => {
    const { root } = await openAccount(accountInfo(), { bookings: [bookingInfo()] });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const showAll = section(root, 'Recent transactions')?.querySelector('pn-section-header button');
    expect(showAll?.getAttribute('aria-label')).toBe('Show all transactions');
    (showAll as HTMLButtonElement).click();
    expect(navigate).toHaveBeenCalledWith(
      ['/transactions'],
      expect.objectContaining({ queryParams: { accountId: [SAVINGS_ID] } }),
    );
  });

  it('opens a booking (S05), whose Back returns here', async () => {
    const { root, refresh } = await openAccount(accountInfo(), { bookings: [bookingInfo()] });
    const router = TestBed.inject(Router);
    section(root, 'Recent transactions')
      ?.querySelector<HTMLButtonElement>('button.pn-row')
      ?.click();
    await refresh();
    expect(router.url).toBe(`/transactions/${bookingInfo().id}`);
    await answerBooking(bookingInfo());
    await refresh();

    root.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click();
    await refresh();
    expect(router.url).toBe(`/accounts/${SAVINGS_ID}`);
    http().expectOne(URL).flush(accountInfo());
    await settle();
    answerAccountParts(accountInfo());
  });

  it('shows a deleted booking again that comes back (“Undo” on S05)', async () => {
    const { root, refresh } = await openAccount(accountInfo(), { goals: [goalInfo()] });
    const restore = async (goal: GoalInfo) => {
      const restoring = TestBed.inject(BookingsService).restore('b1');
      await settle();
      http()
        .match('/api/auth/csrf')
        .forEach((request) => request.flush({ csrfToken: 'csrf-1' }));
      await settle();
      http()
        .expectOne({ method: 'POST', url: '/api/bookings/b1/restore' })
        .flush({ booking: bookingInfo(), goals: [goal], events: [] });
      await restoring;
    };
    await restore(goalInfo({ id: 'other', accountId: 'other' }));
    http().expectNone(URL);

    await restore(goalInfo());
    http().expectOne(URL).flush(accountInfo());
    await settle();
    answerAccountParts(accountInfo(), [goalInfo()], [bookingInfo()]);
    await refresh();
    expect(rowTexts(section(root, 'Recent transactions'))).toHaveLength(1);
  });

  it('says so when no goal uses the account and nothing was booked', async () => {
    const { root } = await openAccount(accountInfo());
    expect(textOf(section(root, 'Savings goals using this account'))).toContain(
      'No savings goal uses this account.',
    );
    expect(textOf(section(root, 'Recent transactions'))).toContain('No transactions yet');
    expect(button(root, 'Show all')).toBeUndefined();
  });

  it('leaves out goals and bookings for a member who cannot see the goals', async () => {
    const { root } = await openAccount(accountInfo({ householdId: SHARED_ID }), {
      goals: null,
      user: withoutGoals(),
    });
    expect([...root.querySelectorAll('h2')].map(textOf)).toEqual(['Details']);
    expect(textOf(root.querySelector('.pn-stat-value'))).toBe('€8,450.00');
  });

  it('does not exist when the API answers 404, and leads back to the accounts', async () => {
    const { root, refresh } = await openSignedIn(`/accounts/${SAVINGS_ID}`);
    expect(menuInPlace(root)).toBeNull();
    failWith(URL, 404, ErrorCode.NOT_FOUND);
    await answerRefresh(me({}, 'en'));
    await refresh();
    expect(menuInPlace(root)).toBeNull();
    const empty = root.querySelector<HTMLElement>('pn-empty-state')!;
    expect(textOf(empty)).toContain('Not found');
    click(empty, 'Back');
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/accounts');
  });

  it('offers to try again when loading fails', async () => {
    const { root, refresh } = await openSignedIn(`/accounts/${SAVINGS_ID}`);
    failWith(URL, 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    click(root, 'Retry');
    await settle();
    http().expectOne(URL).flush(accountInfo());
    await settle();
    answerAccountParts(accountInfo());
    await refresh();
    expect(textOf(root.querySelector(LEVEL_1))).toBe('Tagesgeld Urlaub');
  });

  describe('and the active household', () => {
    const user = (active = PRIVATE_ID) =>
      withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], active);

    it('makes the household of the account active first (a link from elsewhere)', async () => {
      const shared = accountInfo({ householdId: SHARED_ID });
      const { root, refresh } = await openSignedIn(`/accounts/${SAVINGS_ID}`, null, user());
      http().expectOne(URL).flush(shared);
      await answerCsrf();
      await answerSwitch(user(SHARED_ID));
      answerAccountParts(shared);
      await refresh();
      expect(textOf(root.querySelector(LEVEL_1))).toBe('Tagesgeld Urlaub');
    });

    it('does not switch any more once the user has left the page', async () => {
      const { refresh } = await openSignedIn(`/accounts/${SAVINGS_ID}`, null, user());
      const request = http().expectOne(URL);
      await TestBed.inject(Router).navigateByUrl('/more');
      request.flush(accountInfo({ householdId: SHARED_ID }));
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/more');
    });

    it('goes back to the accounts when the user switches to another household', async () => {
      const { refresh } = await openAccount(accountInfo(), { user: user() });
      TestBed.inject(SessionService).updatePreferences({
        ...me().preferences,
        activeHouseholdId: SHARED_ID,
      });
      await refresh();
      expect(TestBed.inject(Router).url).toBe('/accounts');
    });
  });

  describe('changing the balance', () => {
    const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet');
    const asMember = (canEdit: boolean) =>
      withHouseholds(me({}, 'en'), [sharedSummary({ role: 'member', canEdit })]);
    const foreign = () => outdatedCash({ householdId: SHARED_ID, ownedByMe: false });
    const IGNORE = { method: 'POST', url: `/api/accounts/${CASH_ID}/attention/ignore` };
    afterEach(() => sheet()?.remove());

    it('opens B10 and shows the new balance; the warning is gone', async () => {
      const { root, refresh } = await openAccount(outdatedCash());
      click(root.querySelector('pn-banner')!, 'Change balance');
      await refresh();
      typeInto(sheet()!, 'balance', '200');
      click(sheet()!, 'Save balance');
      await answerCsrf();
      http()
        .expectOne({ method: 'PUT', url: `/api/accounts/${CASH_ID}/balance` })
        .flush(outdatedCash({ balanceCents: 20_000, balanceUpdatedAt: NOW.toISOString() }));
      await refresh();
      expect(textOf(root.querySelector('.pn-stat-value'))).toBe('€200.00');
      expect(textOf(root.querySelector('.pn-stat-hint'))).toBe('Last changed: Today');
      expect(root.querySelector('pn-banner')).toBeNull();
    });

    it('“Ignore” hides the warning', async () => {
      const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
      const { root, refresh } = await openAccount(outdatedCash());
      click(root, 'Ignore');
      await answerCsrf();
      http()
        .expectOne(IGNORE)
        .flush(outdatedCash({ attentionIgnoredAt: NOW.toISOString() }));
      await refresh();
      expect(root.querySelector('pn-banner')).toBeNull();
      expect(toast).toHaveBeenCalledWith('Reminder hidden for 30 days', { tone: 'success' });
    });

    it('“Ignore” keeps the warning and says why when it fails', async () => {
      const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
      const { root, refresh } = await openAccount(outdatedCash());
      click(root, 'Ignore');
      await answerCsrf();
      failWith(IGNORE, 403, ErrorCode.FORBIDDEN);
      await answerRefresh(me({}, 'en'));
      await refresh();
      expect(toast.mock.calls[0]?.[0]).toContain('You don’t have permission');
      expect(textOf(root.querySelector('pn-banner'))).toContain('Check balance');
      expect(button(root, 'Ignore')).toBeDefined();
    });

    it('is offered to a member who may edit', async () => {
      const { root } = await openAccount(foreign(), { user: asMember(true) });
      expect(button(root, 'Ignore')).toBeDefined();
      expect(root.querySelector('pn-stat ~ button')).not.toBeNull();
    });

    it('is missing for a member who may only view; the warning stays', async () => {
      const { root } = await openAccount(foreign(), { user: asMember(false) });
      expect(textOf(root.querySelector('pn-banner'))).toContain('Check balance');
      expect(button(root, 'Ignore')).toBeUndefined();
      expect(button(root, 'Change balance')).toBeUndefined();
    });

    it('is offered to the owner even without the right to edit', async () => {
      const own = outdatedCash({ householdId: SHARED_ID });
      const { root } = await openAccount(own, { user: asMember(false) });
      expect(button(root, 'Change balance')).toBeDefined();
    });
  });

  describe('More actions', () => {
    const member = (canEdit: boolean) =>
      withHouseholds(me({}, 'en'), [sharedSummary({ role: 'member', canEdit })]);
    const more = (root: HTMLElement) =>
      root.querySelector<HTMLButtonElement>('button[aria-label="More actions"]');
    /** Opens the menu and returns its items. */
    const menu = async (root: HTMLElement, refresh: () => Promise<void>) => {
      more(root)?.click();
      await refresh();
      return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    };

    it.each<[string, Partial<AccountInfo>, MeResponse, string[]]>([
      [
        'an admin',
        { ownedByMe: false },
        me({}, 'en'),
        ['Edit account', 'Change balance', 'View', 'Delete account'],
      ],
      [
        'the owner',
        { householdId: SHARED_ID },
        member(false),
        ['Edit account', 'Change balance', 'View', 'Delete account'],
      ],
      [
        'a member who may edit',
        { householdId: SHARED_ID, ownedByMe: false },
        member(true),
        ['Change balance', 'View'],
      ],
      [
        // It changes only what they see themselves (B23).
        'a member who may only view',
        { householdId: SHARED_ID, ownedByMe: false },
        member(false),
        ['View'],
      ],
    ])('offers %s what they may do', async (_, account, user, labels) => {
      const { root, refresh } = await openAccount(accountInfo(account), { user });
      expect((await menu(root, refresh)).map(textOf)).toEqual(labels);
    });

    describe('Delete account', () => {
      const DELETE = { method: 'DELETE', url: URL };
      const dialog = () => document.body.querySelector<HTMLElement>('.pn-dialog');
      /** Chooses "Delete account" and answers the question. */
      const remove = async (confirmed: boolean, account = accountInfo(), user?: MeResponse) => {
        const confirm = vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(confirmed);
        const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
        const { root, refresh } = await openAccount(account, {
          goals: user ? null : [],
          user,
        });
        (await menu(root, refresh)).find((item) => textOf(item) === 'Delete account')?.click();
        await settle();
        return { root, refresh, confirm, toast };
      };

      it('asks first and does nothing on Cancel', async () => {
        const { confirm } = await remove(false);
        expect(confirm).toHaveBeenCalledWith(
          expect.objectContaining({
            title: 'Delete “Tagesgeld Urlaub”?',
            confirmLabel: 'Delete account',
            kind: 'destructive',
          }),
        );
        http().expectNone(DELETE);
      });

      it('deletes the account and goes back to the list', async () => {
        const { refresh, toast } = await remove(true);
        await answerCsrf();
        http().expectOne(DELETE).flush(null, { status: 204, statusText: 'No Content' });
        await refresh();
        expect(TestBed.inject(Router).url).toBe('/accounts');
        expect(toast).toHaveBeenCalledWith('“Tagesgeld Urlaub” deleted', { tone: 'success' });
      });

      it('stays where the user has gone while the account was being deleted', async () => {
        const { refresh } = await remove(true);
        await answerCsrf();
        const request = http().expectOne(DELETE);
        await TestBed.inject(Router).navigateByUrl('/more');
        request.flush(null, { status: 204, statusText: 'No Content' });
        await refresh();
        expect(TestBed.inject(Router).url).toBe('/more');
      });

      it('lists the goals that still use the account', async () => {
        const { refresh, toast } = await remove(true);
        await answerCsrf();
        failWith(DELETE, 409, ErrorCode.ACCOUNT_HAS_GOALS);
        await settle();
        http()
          .expectOne(`${URL}/goals`)
          .flush([goalInfo(), goalInfo({ id: 'g2', name: 'Notgroschen' })]);
        await refresh();
        expect(textOf(dialog())).toContain('“Tagesgeld Urlaub” is still in use');
        expect([...(dialog()?.querySelectorAll('li') ?? [])].map(textOf)).toEqual([
          'Urlaub Portugal',
          'Notgroschen',
        ]);
        expect(toast).not.toHaveBeenCalled();
        click(dialog()!, 'Got it');
        await refresh();
        expect(TestBed.inject(Router).url).toBe(`/accounts/${SAVINGS_ID}`);
      });

      it('says whom to ask when the user cannot see the goals', async () => {
        const own = accountInfo({ householdId: SHARED_ID });
        const { refresh } = await remove(true, own, withoutGoals());
        await answerCsrf();
        failWith(DELETE, 409, ErrorCode.ACCOUNT_HAS_GOALS);
        await settle();
        await refresh();
        expect(textOf(dialog())).toContain('Ask a manager to move them to another account.');
        expect(dialog()?.querySelector('li')).toBeNull();
      });

      it('shows “Not found” when the account was deleted meanwhile', async () => {
        const { root, refresh, toast } = await remove(true);
        await answerCsrf();
        failWith(DELETE, 404, ErrorCode.NOT_FOUND);
        await settle();
        failWith(URL, 404, ErrorCode.NOT_FOUND);
        await answerRefresh(me({}, 'en'));
        await refresh();
        expect(textOf(root.querySelector('pn-empty-state'))).toContain('Not found');
        expect(toast.mock.calls[0]?.[0]).toContain('This account no longer exists');
      });

      it('is not sent offline', async () => {
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        const { toast } = await remove(true);
        http().expectNone(DELETE);
        expect(toast.mock.calls[0]?.[0]).toContain('You are offline.');
      });
    });

    it('opens B09 and shows the saved account', async () => {
      const { root, refresh } = await openAccount(accountInfo());
      (await menu(root, refresh)).find((item) => textOf(item) === 'Edit account')?.click();
      await refresh();
      const sheet = document.body.querySelector<HTMLElement>('.pn-sheet')!;
      typeInto(sheet, 'name', 'Reise');
      await refresh();
      click(sheet, 'Save changes');
      await answerCsrf();
      http()
        .expectOne({ method: 'PATCH', url: URL })
        .flush(accountInfo({ name: 'Reise' }));
      await refresh();
      expect(textOf(root.querySelector(LEVEL_1))).toBe('Reise');
      sheet.remove();
    });
  });

  it('opens from its row on S06', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: provideTestApp({ routes, accounts: [accountInfo()] }),
    });
    const { root, refresh } = await openSignedIn('/accounts');
    root.querySelector<HTMLButtonElement>('button.pn-row')?.click();
    await refresh();
    http().expectOne(URL).flush(accountInfo());
    await settle();
    answerAccountParts(accountInfo());
    await refresh();
    expect(TestBed.inject(Router).url).toBe(`/accounts/${SAVINGS_ID}`);
    expect(root.querySelector('button[aria-label="Back"]')).not.toBeNull();
  });
});
