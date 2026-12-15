import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode, type GoalInfo, type MeResponse } from '@fintrack/shared';
import { GOAL_ID, NOW, goalInfo } from '../../../testing/accounts';
import {
  PRIVATE_ID,
  SHARED_ID,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  LEVEL_1,
  click,
  failWith,
  http,
  me,
  openSignedIn,
  provideTestApp,
  textOf,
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

  async function open(goals: GoalInfo[], user: MeResponse = me({}, 'en')) {
    const page = await openSignedIn('/goals', null, user);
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
    expect(textOf(root.querySelector('h1'))).toBe('More');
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
    expect(navigate).toHaveBeenCalledWith(`/goals/${GOAL_ID}`);
  });
});
