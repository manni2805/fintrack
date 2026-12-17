import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { type AccountInfo, ErrorCode, type MeResponse } from '@fintrack/shared';
import { NOW, accountInfo, outdatedCash } from '../../../testing/accounts';
import {
  PRIVATE_ID,
  SHARED_ID,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  LEVEL_1,
  answerCsrf,
  button,
  click,
  failWith,
  http,
  me,
  openSignedIn,
  provideTestApp,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { FakeWideQuery } from '../../../testing/wide-layout';
import { CLOCK } from '../../core/clock';
import { WIDE_LAYOUT_QUERY } from '../../core/layout/wide-layout';
import { SessionService } from '../../core/auth/session.service';
import { routes } from '../../app.routes';

const listOf = (householdId: string) => `/api/households/${householdId}/accounts`;

describe('S06 accounts', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ routes, accounts: 'backend' }),
        { provide: CLOCK, useValue: () => NOW },
      ],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  async function open(accounts: AccountInfo[], user: MeResponse = me({}, 'en')) {
    const page = await openSignedIn('/accounts', null, user);
    http()
      .expectOne(listOf(user.activeHouseholdId ?? ''))
      .flush(accounts);
    await page.refresh();
    return page;
  }
  const rows = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('pn-list-row')];
  /** The texts of a tile: value and hint. */
  const stat = (root: HTMLElement, label: string) => {
    const tile = [...root.querySelectorAll('pn-stat')].find(
      (s) => textOf(s.querySelector('.pn-stat-label')) === label,
    );
    return ['.pn-stat-value', '.pn-stat-hint'].map((part) => textOf(tile?.querySelector(part)));
  };

  it('shows every account with its bank, balance and “Check balance” when it is outdated', async () => {
    const { root } = await open([
      accountInfo(),
      outdatedCash(),
      accountInfo({ id: 'c', name: 'Depot', bankKey: null, bankName: 'Bank am Platz' }),
    ]);
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(textOf(root.querySelector('h1'))).toBe('Accounts');
    const texts = rows(root).map((row) => ({
      title: textOf(row.querySelector('.pn-row-title')),
      sub: textOf(row.querySelector('.pn-row-sub')),
      value: textOf(row.querySelector('.pn-row-value')),
    }));
    expect(texts).toEqual([
      { title: 'Tagesgeld Urlaub', sub: 'ING', value: '€8,450.00' },
      { title: 'Spardose', sub: 'Cash Check balance', value: '€180.00' },
      { title: 'Depot', sub: 'Bank am Platz', value: '€8,450.00' },
    ]);
    expect(rows(root)[1]?.querySelector('pn-badge')?.classList).toContain('pn-badge-warning');
    expect(textOf(root)).toContain('All accounts are maintained by hand.');
  });

  describe('“All transactions”', () => {
    const withYears = (years: number[] | 'backend') =>
      TestBed.resetTestingModule().configureTestingModule({
        providers: [
          ...provideTestApp({ routes, accounts: 'backend', years }),
          { provide: CLOCK, useValue: () => NOW },
        ],
      });
    const all = (root: HTMLElement) =>
      rows(root)
        .find((row) => textOf(row) === 'All transactions')
        ?.querySelector('button');

    it('leads to S08 once there are bookings', async () => {
      withYears([2026]);
      const { root } = await open([accountInfo()]);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      all(root)?.click();
      expect(navigate.mock.calls[0]?.[0]).toEqual(['/transactions']);
    });

    it('is missing without bookings, and when it is not known whether there are some', async () => {
      const { root } = await open([accountInfo()]);
      expect(all(root)).toBeUndefined();

      withYears('backend');
      const other = await open([accountInfo()]);
      failWith(`/api/households/${PRIVATE_ID}/bookings/years`, 500, ErrorCode.INTERNAL_ERROR);
      await other.refresh();
      expect(all(other.root)).toBeUndefined();
    });

    it('is missing, and nothing is asked, for a member who cannot see the goals', async () => {
      withYears('backend');
      const user = withHouseholds(
        me({}, 'en'),
        [sharedSummary({ role: 'member', canEdit: false })],
        SHARED_ID,
        { shareGoals: false },
      );
      const { root } = await open([accountInfo({ householdId: SHARED_ID })], user);
      expect(all(root)).toBeUndefined();
    });
  });

  it.each([true, false])('is a start page without Back (from 840 px: %s)', async (wide) => {
    TestBed.overrideProvider(WIDE_LAYOUT_QUERY, { useValue: new FakeWideQuery(wide) });
    const { root } = await open([accountInfo()]);
    expect(textOf(root.querySelector('.ft-bar-large h1'))).toBe('Accounts');
    expect(root.querySelector('button[aria-label="Back"]')).toBeNull();
  });

  it('opens the tooltip of “+” into the window, so the page cannot be pushed sideways', async () => {
    const { root } = await open([accountInfo()]);
    expect(root.querySelector('ft-page-header pn-icon-group .pn-tip-start')).not.toBeNull();
  });

  it('shows the initials of the bank, and without a bank the icon of the account type', async () => {
    const { root } = await open([
      accountInfo({ bankKey: 'trade-republic' }),
      outdatedCash({ type: 'cash' }),
    ]);
    const [withBank, cash] = rows(root);
    const tile = withBank?.querySelector('.pn-row-icon .pn-avatar-square');
    expect(textOf(tile)).toBe('TR');
    // The row names the bank, so the tile is decorative.
    expect(tile?.closest('[role="img"]')).toBeNull();
    expect(cash?.querySelector('.pn-avatar-square')).toBeNull();
    expect(cash?.querySelector('.pn-row-icon svg')).not.toBeNull();
  });

  it('adds the balances up, also negative ones, and names the oldest', async () => {
    const { root } = await open([accountInfo(), outdatedCash({ balanceCents: -900_000 })]);
    expect(textOf(root.querySelector('h2'))).toBe('Total balance');
    expect(stat(root, 'All accounts')).toEqual(['−€550.00', 'Oldest balance from 3 November']);
  });

  it('counts accounts, banks and balances set in the last 30 days in the tiles', async () => {
    const ignored = outdatedCash({ attentionIgnoredAt: '2026-12-14T09:00:00.000Z' });
    const { root } = await open([accountInfo(), accountInfo({ id: 'b' }), ignored]);
    expect(stat(root, 'Accounts')).toEqual(['3', '1 bank']);
    // Ignoring hides the badge, but the balance is still old.
    expect(stat(root, 'Up to date')).toEqual(['2 of 3', 'Changed in the last 30 days']);
    expect(root.querySelector('pn-badge')).toBeNull();
  });

  it('formats amounts and texts in German', async () => {
    const { root } = await open([outdatedCash()], me({}, 'de'));
    expect(textOf(root.querySelector('h1'))).toBe('Konten');
    expect(textOf(rows(root)[0]?.querySelector('.pn-row-value'))).toBe('180,00 €');
    expect(textOf(rows(root)[0])).toContain('Kontostand prüfen');
    expect(stat(root, 'Alle Konten')).toEqual(['180,00 €', 'Ältester Stand vom 3. November']);
  });

  it('shows the empty state without accounts (Z10)', async () => {
    const { root } = await open([]);
    expect(textOf(root.querySelector('pn-empty-state'))).toContain('No accounts yet');
    expect(root.querySelector('pn-stat')).toBeNull();
    expect(root.querySelector('pn-list')).toBeNull();
  });

  describe('adding an account', () => {
    const asMember = (canEdit: boolean) =>
      withHouseholds(me({}, 'en'), [sharedSummary({ role: 'member', canEdit })]);
    const plus = (root: HTMLElement) =>
      root.querySelector<HTMLButtonElement>('button[aria-label="Add account"]');

    it('opens B09 from the header and shows the new account', async () => {
      const { root, refresh } = await open([accountInfo()]);
      plus(root)?.click();
      await refresh();
      const sheet = document.body.querySelector<HTMLElement>('.pn-sheet')!;
      typeInto(sheet, 'name', 'Spardose');
      click(sheet, 'Add account');
      await answerCsrf();
      http()
        .expectOne({ method: 'POST', url: listOf(PRIVATE_ID) })
        .flush(outdatedCash());
      await refresh();
      expect(rows(root)).toHaveLength(2);
      expect(stat(root, 'All accounts')[0]).toBe('€8,630.00');
      sheet.remove();
    });

    it('is the action of the empty state', async () => {
      const { root } = await open([]);
      expect(button(root.querySelector('pn-empty-state')!, 'Add account')).toBeDefined();
    });

    it('is offered to a member who may edit', async () => {
      const { root } = await open([outdatedCash()], asMember(true));
      expect(plus(root)).not.toBeNull();
    });

    it('is missing for a member who may only view', async () => {
      const { root } = await open([], asMember(false));
      expect(plus(root)).toBeNull();
      expect(textOf(root.querySelector('pn-empty-state'))).toBe('No accounts yet');
    });
  });

  it('shows the active household below the title and loads again after a switch', async () => {
    const user = withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], PRIVATE_ID);
    const { root, refresh } = await open([accountInfo()], user);
    const link = () => textOf(root.querySelector('.ft-household-switcher-title > button'));
    expect(link()).toBe('Private');
    TestBed.inject(SessionService).updatePreferences({
      ...me().preferences,
      activeHouseholdId: SHARED_ID,
    });
    await refresh();
    expect(rows(root)).toHaveLength(0);
    http()
      .expectOne(listOf(SHARED_ID))
      .flush([outdatedCash({ householdId: SHARED_ID })]);
    await refresh();
    expect(link()).toBe('Wir zwei');
    expect(textOf(rows(root)[0])).toContain('Spardose');
  });

  it('is a page that does not exist for a member who cannot see the accounts', async () => {
    const user = withHouseholds(
      me({}, 'en'),
      [privateSummary(), sharedSummary({ role: 'member', canEdit: true })],
      SHARED_ID,
      { shareBalances: false },
    );
    const { root, refresh } = await openSignedIn('/accounts', null, user);
    http().expectNone(listOf(SHARED_ID));
    expect(textOf(root.querySelector('pn-empty-state'))).toContain('Not found');
    expect(textOf(root)).not.toContain('Total balance');
    click(root, 'Back');
    await refresh();
    expect(textOf(root.querySelector('h1'))).toBe('Overview');
  });

  it('offers to try again when loading fails', async () => {
    const { root, refresh } = await openSignedIn('/accounts');
    failWith(listOf(PRIVATE_ID), 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    expect(textOf(root.querySelector('pn-banner'))).toContain('Something went wrong.');
    click(root, 'Retry');
    await refresh();
    http().expectOne(listOf(PRIVATE_ID)).flush([accountInfo()]);
    await refresh();
    expect(root.querySelector('pn-banner')).toBeNull();
    expect(rows(root)).toHaveLength(1);
  });

  it('says so when it is offline and was never loaded', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { root, refresh } = await openSignedIn('/accounts');
    http().expectOne(listOf(PRIVATE_ID)).error(new ProgressEvent('error'));
    await refresh();
    expect(textOf(root.querySelector('pn-empty-state'))).toContain('Not available offline');
    expect(root.querySelector('pn-banner')).toBeNull();
  });
});
