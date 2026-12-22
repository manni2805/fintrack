import { TestBed } from '@angular/core/testing';
import { ErrorCode, type MeResponse, type PageViews, pageViews } from '@fintrack/shared';
import {
  NOW,
  SAVINGS_ID,
  accountInfo,
  answerAccountParts,
  bookingInfo,
  goalInfo,
  openAccount,
  outdatedCash,
} from '../../../testing/accounts';
import {
  PRIVATE_ID,
  SHARED_ID,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  type TestAppOptions,
  answerCsrf,
  button,
  click,
  failWith,
  http,
  me,
  openSignedIn,
  provideTestApp,
  settle,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { ForegroundRefresh } from '../../core/auth/foreground-refresh';
import { CLOCK } from '../../core/clock';
import { Connectivity } from '../../core/network/connectivity';

const GET = { method: 'GET', url: '/api/me/preferences' };
const PATCH = { method: 'PATCH', url: '/api/me/preferences' };
const URL = `/api/accounts/${SAVINGS_ID}`;
const ALL_OFF = { balance: false, details: false, goals: false, recentBookings: false };
const DETAILS = 'Details';
const GOALS = 'Savings goals using this account';
const RECENT = 'Recent transactions';

/** B23 on S07: which sections of the account pages the user sees in a household. */
describe('S07 the visible sections', () => {
  let now = NOW;
  const setUp = (options: TestAppOptions = {}) =>
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ routes, ...options }),
        { provide: CLOCK, useValue: () => now },
      ],
    });
  const chosen = (account: Partial<PageViews['account']>, id = PRIVATE_ID) => ({
    [id]: pageViews({ account }),
  });
  beforeEach(() => (now = NOW));
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((sheet) => sheet.remove());
  });

  const titles = (root: HTMLElement) => [...root.querySelectorAll('section h2')].map(textOf);
  const more = (root: HTMLElement) =>
    root.querySelector<HTMLButtonElement>('button[aria-label="More actions"]');
  const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet')!;
  const switches = () => [...sheet().querySelectorAll<HTMLButtonElement>('[role="switch"]')];
  const labels = () => switches().map((one) => one.getAttribute('aria-label'));
  const toggle = (label: string) =>
    switches()
      .find((one) => one.getAttribute('aria-label') === label)
      ?.click();
  const menu = async (root: HTMLElement, refresh: () => Promise<void>) => {
    more(root)?.focus();
    more(root)?.click();
    await refresh();
    return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  };
  const openView = async (root: HTMLElement, refresh: () => Promise<void>) => {
    (await menu(root, refresh)).find((item) => textOf(item) === 'View')?.click();
    await refresh();
  };
  /** Opens the page; the spec answers each read of the choice after the first one. */
  async function openAsking(first: Record<string, PageViews>) {
    setUp({ pageViews: 'backend' });
    const page = await openSignedIn(`/accounts/${SAVINGS_ID}`);
    http().expectOne(GET).flush({ pageViews: first });
    http().expectOne(URL).flush(accountInfo());
    await settle();
    answerAccountParts(accountInfo());
    await page.refresh();
    return page;
  }
  const inShared = (sharing = {}): MeResponse =>
    withHouseholds(
      me({}, 'en'),
      [privateSummary(), sharedSummary({ role: 'member', canEdit: false })],
      SHARED_ID,
      sharing,
    );

  it.each<[keyof PageViews['account'], string[]]>([
    ['details', [GOALS, RECENT]],
    ['goals', [DETAILS, RECENT]],
    ['recentBookings', [DETAILS, GOALS]],
  ])('leaves out “%s” when it is switched off', async (section, left) => {
    setUp({ pageViews: chosen({ [section]: false }) });
    const { root } = await openAccount(accountInfo(), {
      goals: [goalInfo()],
      bookings: [bookingInfo()],
    });
    expect(titles(root)).toEqual(left);
    expect(root.querySelector('pn-stat')).not.toBeNull();
  });

  it('keeps the warning and the way to change the balance without the balance', async () => {
    setUp({ pageViews: chosen({ balance: false }) });
    const { root, refresh } = await openAccount(outdatedCash());
    expect(root.querySelector('pn-stat')).toBeNull();
    expect(textOf(root.querySelector('pn-banner'))).toContain('Check balance');
    expect(button(root.querySelector('pn-banner')!, 'Change balance')).toBeDefined();
    expect((await menu(root, refresh)).map(textOf)).toContain('Change balance');
  });

  it('is chosen in the sheet, for all accounts of the household', async () => {
    const { root, refresh } = await openAsking({});
    await openView(root, refresh);
    expect(textOf(sheet())).toContain('Choose what appears on the account pages.');
    expect(textOf(sheet())).toContain('only to you and the household “Private”');
    expect(labels()).toEqual(['Balance', DETAILS, GOALS, RECENT]);
    toggle(GOALS);
    await refresh();
    click(sheet(), 'Done');
    await answerCsrf();
    const request = http().expectOne(PATCH);
    expect(request.request.body).toEqual({
      pageViews: { [PRIVATE_ID]: { account: { goals: false } } },
    });
    request.flush({ pageViews: chosen({ goals: false }) });
    // Read again, so the device keeps the new choice for offline reading.
    await settle();
    http()
      .expectOne(GET)
      .flush({ pageViews: chosen({ goals: false }) });
    await refresh();
    expect(titles(root)).toEqual([DETAILS, RECENT]);
    expect(document.activeElement).toBe(more(root));
  });

  it('reads the choice again when an answer got lost and the sheet is closed', async () => {
    const { root, refresh } = await openAsking({});
    await openView(root, refresh);
    toggle(DETAILS);
    click(sheet(), 'Done');
    await answerCsrf();
    http().expectOne(PATCH).error(new ProgressEvent('error'));
    await refresh();
    sheet().querySelector<HTMLElement>('[aria-label="Close"]')?.click();
    await refresh();
    http()
      .expectOne(GET)
      .flush({ pageViews: chosen({ details: false }) });
    await refresh();
    expect(titles(root)).toEqual([GOALS, RECENT]);
  });

  it('does not offer goals and transactions to a member who cannot see the goals', async () => {
    setUp();
    const account = accountInfo({ householdId: SHARED_ID, ownedByMe: false });
    const user = inShared({ shareGoals: false });
    const { root, refresh } = await openAccount(account, { goals: null, user });
    await openView(root, refresh);
    expect(labels()).toEqual(['Balance', DETAILS]);
    expect(textOf(sheet())).toContain('the household “Wir zwei”');
  });

  it('says so when everything is switched off, and offers “View”', async () => {
    const { root, refresh } = await openAsking(chosen(ALL_OFF));
    const empty = root.querySelector('pn-empty-state')!;
    expect(textOf(empty)).toBe('Nothing selected Choose under “View” what appears here. View');
    expect(titles(root)).toEqual([]);
    button(empty, 'View')?.focus();
    click(empty, 'View');
    await refresh();
    toggle(DETAILS);
    await refresh();
    click(sheet(), 'Done');
    await answerCsrf();
    http()
      .expectOne(PATCH)
      .flush({ pageViews: chosen({ ...ALL_OFF, details: true }) });
    await settle();
    // Without this answer the page shows what the change was answered with.
    failWith(GET, 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    expect(root.querySelector('pn-empty-state')).toBeNull();
    expect(titles(root)).toEqual([DETAILS]);
    // The button that opened the sheet is gone.
    expect(document.activeElement).toBe(more(root));
  });

  it('says so as well when only sections are on that the member cannot see', async () => {
    const views = chosen({ balance: false, details: false }, SHARED_ID);
    setUp({ pageViews: views });
    const account = accountInfo({ householdId: SHARED_ID, ownedByMe: false });
    const user = inShared({ shareGoals: false });
    const { root } = await openAccount(account, { goals: null, user });
    expect(textOf(root.querySelector('pn-empty-state'))).toContain('Nothing selected');
  });

  describe('while the choice is read', () => {
    async function open() {
      setUp({ pageViews: 'backend' });
      const page = await openSignedIn(`/accounts/${SAVINGS_ID}`);
      http().expectOne(URL).flush(accountInfo());
      await settle();
      answerAccountParts(accountInfo());
      await page.refresh();
      return page;
    }

    it('shows no section that may be switched off', async () => {
      const { root, refresh } = await open();
      expect(root.querySelector('[aria-busy="true"]')).not.toBeNull();
      expect(root.querySelector('pn-stat')).toBeNull();
      expect(titles(root)).toEqual([]);
      http()
        .expectOne(GET)
        .flush({ pageViews: chosen({ goals: false }) });
      await refresh();
      expect(titles(root)).toEqual([DETAILS, RECENT]);
      expect(root.querySelector('[aria-busy="true"]')).toBeNull();
    });

    it('shows the defaults when it cannot be read', async () => {
      const { root, refresh } = await open();
      failWith(GET, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(titles(root)).toEqual([DETAILS, GOALS, RECENT]);
      expect(root.querySelector('ft-load-problem pn-banner')).toBeNull();
    });

    it('reads it again in the foreground and when FinTrack can be reached again', async () => {
      const { root, refresh } = await open();
      http().expectOne(GET).flush({ pageViews: {} });
      await refresh();
      TestBed.inject(ForegroundRefresh);
      now = new Date(NOW.getTime() + 6 * 60_000);
      document.dispatchEvent(new Event('visibilitychange'));
      await settle();
      http().expectOne('/api/auth/me').flush(me({}, 'en'));
      http()
        .expectOne(GET)
        .flush({ pageViews: chosen({ details: false }) });
      await refresh();
      expect(titles(root)).toEqual([GOALS, RECENT]);

      const connectivity = TestBed.inject(Connectivity);
      connectivity.lost();
      connectivity.reached();
      await settle();
      http().expectOne(GET).flush({ pageViews: {} });
      http().expectOne(URL).flush(accountInfo());
      await settle();
      answerAccountParts(accountInfo());
      await refresh();
      expect(titles(root)).toEqual([DETAILS, GOALS, RECENT]);
    });
  });

  it('can be looked at offline, where “Done” says why it cannot save', async () => {
    setUp({ pageViews: chosen({ goals: false }) });
    const { root, refresh } = await openAccount(accountInfo());
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await refresh();
    expect(titles(root)).toEqual([DETAILS, RECENT]);
    await openView(root, refresh);
    expect(button(sheet(), 'Done')?.disabled).toBe(true);
    expect(textOf(sheet())).toContain('You are offline');
  });
});
