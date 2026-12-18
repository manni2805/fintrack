import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import {
  type AccountInfo,
  ErrorCode,
  type GoalInfo,
  type HouseholdSharing,
  type MeResponse,
} from '@fintrack/shared';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnToast } from '@manni2805/pane/toast';
import { GOAL_ID, NOW, accountInfo, goalInfo } from '../../../testing/accounts';
import { answerGoalParts } from '../../../testing/goals';
import {
  PRIVATE_ID,
  SHARED_ID,
  answerRefresh,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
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
  typeInto,
} from '../../../testing/test-app';
import { SessionService } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';
import { routes } from '../../app.routes';

const listOf = (householdId: string) => `/api/households/${householdId}/goals`;

describe('S02 savings goals', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [...provideTestApp({ routes }), { provide: CLOCK, useValue: () => NOW }],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  async function open(goals: GoalInfo[], user: MeResponse = me({}, 'en'), url = '/goals') {
    const page = await openSignedIn(url, null, user);
    http()
      .expectOne(listOf(user.activeHouseholdId ?? ''))
      .flush(goals);
    await page.refresh();
    return page;
  }
  const cards = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('ft-goal-card')];
  const names = (root: HTMLElement) =>
    cards(root).map((card) => textOf(card.querySelector('[role="heading"]')));
  const tags = (card: HTMLElement | undefined) =>
    [...(card?.querySelectorAll('pn-badge') ?? [])].map(textOf);
  const segments = (root: HTMLElement) =>
    [...root.querySelectorAll<HTMLElement>('pn-segmented [role="radio"]')].map(textOf);
  const empty = (root: HTMLElement) => textOf(root.querySelector('pn-empty-state'));

  const reached = (overrides: Partial<GoalInfo> = {}) =>
    goalInfo({ id: 'r', name: 'Fahrrad', savedCents: 240_000, ...overrides });

  it('shows the active goals in the order of the API', async () => {
    const { root } = await open([
      goalInfo({ id: 'a', name: 'Zelt', dueDate: '2026-12-30' }),
      reached(),
      goalInfo({ id: 'b', name: 'Auto' }),
    ]);
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(textOf(root.querySelector('h1'))).toBe('Savings goals');
    expect(root.querySelector('ft-page-header pn-icon-group ft-notification-bell')).not.toBeNull();
    expect(names(root)).toEqual(['Zelt', 'Auto']);
    expect(textOf(cards(root)[0])).toContain('30 December · 15 days left');
    expect(textOf(cards(root)[0])).toContain('€1,630.00 of €2,400.00');
    expect(segments(root)).toEqual(['Active (2)', 'Reached (1)']);
  });

  it('shows the reached goals in their own segment', async () => {
    const { root, refresh } = await open([goalInfo(), reached()]);
    click(root, 'Reached (1)');
    await refresh();
    expect(names(root)).toEqual(['Fahrrad']);
  });

  it('keeps the segment in the address, without a step of its own in the history', async () => {
    const { root, refresh } = await open([goalInfo(), reached()]);
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate');
    click(root, 'Reached (1)');
    await refresh();
    expect(router.url).toBe('/goals?show=reached');
    expect(navigate.mock.calls[0]?.[1]).toMatchObject({ replaceUrl: true });
    click(root, 'Active (1)');
    await refresh();
    expect(router.url).toBe('/goals');
    expect(names(root)).toEqual(['Urlaub Portugal']);
  });

  it.each([
    ['?show=reached', 'Reached (1)', 'Fahrrad'],
    ['?show=other', 'Active (1)', 'Urlaub Portugal'],
  ])('opens %s with “%s”', async (query, label, name) => {
    const { root } = await open([goalInfo(), reached()], undefined, `/goals${query}`);
    const checked = root.querySelector('pn-segmented [role="radio"][aria-checked="true"]');
    expect(textOf(checked)).toBe(label);
    expect(names(root)).toEqual([name]);
  });

  it('is there again with its segment after “Back” on S03', async () => {
    const { root, refresh } = await open([reached()], undefined, '/goals?show=reached');
    click(root, 'Fahrrad');
    await refresh();
    http().expectOne('/api/goals/r').flush(reached());
    await refresh();
    answerGoalParts(reached());
    await refresh();
    root.querySelector<HTMLElement>('ft-page-header [aria-label="Back"]')?.click();
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/goals?show=reached');
    http().expectOne(listOf(PRIVATE_ID)).flush([reached()]);
  });

  it('names the rhythm and the savings rates on the card', async () => {
    const single = { amountCents: 4_500, rhythm: { type: 'monthly' as const } };
    const { root } = await open([
      goalInfo({ repeatRule: { type: 'yearly' }, rates: { activeCount: 1, single } }),
      goalInfo({ id: 'b', rates: { activeCount: 2, single: null } }),
      goalInfo({ id: 'c', rates: { activeCount: 0, single: null } }),
      goalInfo({ id: 'd', rates: null }),
    ]);
    expect(cards(root).map(tags)).toEqual([
      ['Yearly', '€45.00 monthly'],
      ['2 savings rates'],
      [],
      [],
    ]);
  });

  it('speaks German', async () => {
    const { root } = await open(
      [goalInfo({ repeatRule: { type: 'yearly' }, rates: { activeCount: 2, single: null } })],
      me({}, 'de'),
    );
    expect(textOf(root.querySelector('h1'))).toBe('Sparziele');
    expect(segments(root)).toEqual(['Aktiv (1)', 'Erreicht (0)']);
    expect(tags(cards(root)[0])).toEqual(['Jährlich', '2 Sparraten']);
  });

  it('says so when a segment is empty', async () => {
    const { root, refresh } = await open([reached()]);
    expect(empty(root)).toContain('No active savings goals');
    click(root, 'Reached (1)');
    await refresh();
    expect(root.querySelector('pn-empty-state')).toBeNull();
  });

  it('says so when no goal is reached yet', async () => {
    const { root, refresh } = await open([goalInfo()]);
    click(root, 'Reached (0)');
    await refresh();
    expect(empty(root)).toContain('No savings goal reached yet');
  });

  it('shows the empty state without goals (Z09)', async () => {
    const { root } = await open([]);
    expect(empty(root)).toContain('No savings goals yet');
    expect(root.querySelector('pn-segmented')).toBeNull();
  });

  it('shows only the goals of the active household after a switch, the active ones first', async () => {
    const user = withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], PRIVATE_ID);
    const { root, refresh } = await open([goalInfo(), reached()], user);
    click(root, 'Reached (1)');
    await refresh();
    TestBed.inject(SessionService).updatePreferences({
      ...me().preferences,
      activeHouseholdId: SHARED_ID,
    });
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/goals');
    expect(cards(root)).toHaveLength(0);
    http()
      .expectOne(listOf(SHARED_ID))
      .flush([goalInfo({ householdId: SHARED_ID, name: 'Sofa' })]);
    await refresh();
    expect(names(root)).toEqual(['Sofa']);
  });

  it('is a page that does not exist for a member who cannot see the goals', async () => {
    const user = withHouseholds(
      me({}, 'en'),
      [privateSummary(), sharedSummary({ role: 'member', canEdit: true })],
      SHARED_ID,
      { shareGoals: false },
    );
    const { root, refresh } = await openSignedIn('/goals', null, user);
    http().expectNone(listOf(SHARED_ID));
    expect(empty(root)).toContain('Not found');
    click(root, 'Back');
    await refresh();
    expect(textOf(root.querySelector('h1'))).toBe('Overview');
  });

  it('reads the goals once the member may see them (rights read again in the foreground)', async () => {
    const shared = (shareGoals: boolean) =>
      withHouseholds(
        me({}, 'en'),
        [privateSummary(), sharedSummary({ role: 'member', canEdit: false })],
        SHARED_ID,
        { shareGoals },
      );
    const { root, refresh } = await openSignedIn('/goals', null, shared(false));
    const reading = TestBed.inject(SessionService).refresh();
    http().expectOne('/api/auth/me').flush(shared(true));
    await reading;
    await refresh();
    http()
      .expectOne(listOf(SHARED_ID))
      .flush([goalInfo({ householdId: SHARED_ID })]);
    await refresh();
    expect(names(root)).toEqual(['Urlaub Portugal']);
  });

  it('offers to try again when loading fails', async () => {
    const { root, refresh } = await openSignedIn('/goals');
    failWith(listOf(PRIVATE_ID), 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    click(root, 'Retry');
    await refresh();
    http().expectOne(listOf(PRIVATE_ID)).flush([goalInfo()]);
    await refresh();
    expect(root.querySelector('pn-banner')).toBeNull();
    expect(cards(root)).toHaveLength(1);
  });

  it('opens a goal from its card', async () => {
    const { root } = await open([goalInfo()]);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    click(root, 'Urlaub Portugal');
    expect(navigate).toHaveBeenCalledWith(`/goals/${GOAL_ID}`, expect.anything());
  });

  describe('creating a goal', () => {
    const ACCOUNTS = `/api/households/${PRIVATE_ID}/accounts`;
    const add = (root: HTMLElement) =>
      root.querySelector<HTMLButtonElement>('button[aria-label="Create savings goal"]');
    const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet');
    const member = (canEdit: boolean, sharing: Partial<HouseholdSharing> = {}) =>
      withHouseholds(
        me({}, 'en'),
        [sharedSummary({ role: 'member', canEdit })],
        SHARED_ID,
        sharing,
      );
    /** The shell asks for the accounts as well; they are answered here. */
    const withAccounts = (accounts: AccountInfo[] | 'backend') => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          ...provideTestApp({ routes, accounts }),
          { provide: CLOCK, useValue: () => NOW },
        ],
      });
    };
    afterEach(() => document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove()));

    it('opens the tooltip of “+” into the window, so the page cannot be pushed sideways', async () => {
      const { root } = await open([goalInfo()]);
      expect(root.querySelector('ft-page-header pn-icon-group .pn-tip-start')).not.toBeNull();
    });

    it('adds the goal where the API would list it, without reading the list again', async () => {
      withAccounts([accountInfo()]);
      const { root, refresh } = await open([goalInfo()]);
      const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
      add(root)?.click();
      await refresh();
      typeInto(sheet()!, 'name', 'Auto');
      typeInto(sheet()!, 'target', '100');
      click(sheet()!, 'Create savings goal');
      await answerCsrf();
      http()
        .expectOne({ method: 'POST', url: listOf(PRIVATE_ID) })
        .flush(goalInfo({ id: 'b', name: 'Auto', dueDate: '2027-01-01' }));
      await refresh();
      expect(names(root)).toEqual(['Auto', 'Urlaub Portugal']);
      expect(toast).toHaveBeenCalledWith('Savings goal created', { tone: 'success' });
    });

    it('is the action of the empty state', async () => {
      withAccounts([accountInfo()]);
      const { root, refresh } = await open([]);
      expect(empty(root)).toContain('Create a goal and watch your savings grow.');
      click(root.querySelector('pn-empty-state')!, 'Create savings goal');
      await refresh();
      expect(sheet()).not.toBeNull();
    });

    it.each([
      ['may only view', member(false)],
      ['cannot see the accounts', member(true, { shareBalances: false })],
    ])('is missing for a member who %s', async (_, user) => {
      withAccounts([]);
      const { root } = await open([], user);
      expect(add(root)).toBeNull();
      expect(empty(root)).toBe('No savings goals yet');
    });

    it('explains that a goal needs an account, and offers to add one', async () => {
      withAccounts([]);
      const { root, refresh } = await open([]);
      const confirm = vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(true);
      add(root)?.click();
      await refresh();
      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Add an account first', confirmLabel: 'Add account' }),
      );
      expect(sheet()?.querySelector('ft-account-sheet')).not.toBeNull();
    });

    describe('once the account is added', () => {
      const account = accountInfo({ householdId: SHARED_ID });
      const owner = (activeId: string) =>
        withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], activeId);
      const addAccount = async (between: () => Promise<void> = () => Promise.resolve()) => {
        withAccounts([]);
        const page = await open([], owner(SHARED_ID));
        vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(true);
        add(page.root)?.click();
        await page.refresh();
        typeInto(sheet()!, 'name', account.name);
        click(sheet()!, 'Add account');
        await answerCsrf();
        await between();
        http()
          .expectOne({ method: 'POST', url: `/api/households/${SHARED_ID}/accounts` })
          .flush(account);
        await page.refresh();
      };

      it('goes on with the goal, for which the account is chosen already', async () => {
        await addAccount();
        const select = document.body.querySelector<HTMLSelectElement>(
          'ft-goal-sheet select[name="account"]',
        );
        expect(textOf(select?.selectedOptions[0])).toBe(account.name);
      });

      it('stops when the household was switched meanwhile', async () => {
        await addAccount(async () => {
          TestBed.inject(SessionService).updatePreferences({
            ...me().preferences,
            activeHouseholdId: PRIVATE_ID,
          });
          await settle();
          http().expectOne(listOf(PRIVATE_ID)).flush([]);
        });
        expect(document.body.querySelector('ft-goal-sheet')).toBeNull();
      });
    });

    it('opens nothing when the user does not want to add an account', async () => {
      withAccounts([]);
      const { root, refresh } = await open([]);
      vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(false);
      add(root)?.click();
      await refresh();
      expect(sheet()).toBeNull();
    });

    it('waits for the accounts, and says so when they cannot be read', async () => {
      withAccounts('backend');
      const { root, refresh } = await open([]);
      const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
      add(root)?.click();
      await refresh();
      expect(sheet()).toBeNull();
      failWith(ACCOUNTS, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(toast.mock.calls[0]?.[1]).toEqual({ tone: 'danger' });
      add(root)?.click();
      await refresh();
      http().expectOne(ACCOUNTS).flush([accountInfo()]);
      await refresh();
      expect(sheet()?.querySelector('ft-goal-sheet')).not.toBeNull();
    });

    it('reads the goals again when the household no longer shares them', async () => {
      withAccounts([accountInfo()]);
      const { root, refresh } = await open([goalInfo()]);
      const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
      add(root)?.click();
      await refresh();
      typeInto(sheet()!, 'name', 'Auto');
      typeInto(sheet()!, 'target', '100');
      click(sheet()!, 'Create savings goal');
      await answerCsrf();
      failWith({ method: 'POST', url: listOf(PRIVATE_ID) }, 404, ErrorCode.NOT_FOUND);
      await answerRefresh(me({}, 'en'));
      await settle();
      http().expectOne(listOf(PRIVATE_ID)).flush([goalInfo()]);
      await refresh();
      expect(toast.mock.calls[0]?.[0]).toContain('You can no longer see the savings goals');
    });
  });
});
