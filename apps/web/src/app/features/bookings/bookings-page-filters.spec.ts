import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { GOAL_ID, NOW, SAVINGS_ID, accountInfo, goalInfo } from '../../../testing/accounts';
import { answerBookings, openList, someBookings } from '../../../testing/booking-list';
import { SHARED_ID, sharedSummary, withHouseholds } from '../../../testing/households';
import { button, http, me, provideTestApp, textOf } from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { CLOCK } from '../../core/clock';
import { BookingLink } from './booking-link';

const CASH = '0193c000-0000-7000-8000-000000000002';
const CAR = '0193c000-0000-7000-8000-0000000000a2';

describe('S08 filters', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({
          routes,
          accounts: [accountInfo(), accountInfo({ id: CASH, name: 'Spardose' })],
          years: 'backend',
        }),
        { provide: CLOCK, useValue: () => NOW },
      ],
    }),
  );
  afterEach(() => http().verify());

  const goals = [goalInfo(), goalInfo({ id: CAR, name: 'Auto', accountId: CASH })];
  const url = () => TestBed.inject(Router).url;
  const filters = (root: HTMLElement) => [...root.querySelectorAll('pn-multi-select')];
  const labels = (root: HTMLElement) =>
    filters(root).map((one) => textOf(one.querySelector('.pn-field-label')));
  const filter = (root: HTMLElement, label: string) =>
    filters(root)[labels(root).indexOf(label)] as HTMLElement;
  const chosen = (root: HTMLElement, label: string) =>
    textOf(filter(root, label).querySelector('.pn-multi-text'));
  const trigger = (root: HTMLElement, label: string) =>
    filter(root, label).querySelector<HTMLButtonElement>('.pn-multi-trigger')!;

  /** Opens a filter and answers its options; a second call closes it. */
  async function toggle(root: HTMLElement, refresh: () => Promise<void>, label: string) {
    trigger(root, label).click();
    await refresh();
    return [...filter(root, label).querySelectorAll<HTMLElement>('pn-checkbox')];
  }
  const tick = (options: HTMLElement[], text: string) =>
    options
      .find((option) => textOf(option) === text)
      ?.querySelector<HTMLElement>('input, [role="checkbox"]')
      ?.click();

  it('offers the years with bookings, the months, the accounts and the goals', async () => {
    const { root, refresh } = await openList('', '', someBookings(1), { goals });
    expect(labels(root)).toEqual(['Year', 'Month', 'Account', 'Savings goal']);
    expect(labels(root).map((label) => chosen(root, label))).toEqual(['All', 'All', 'All', 'All']);
    const options = async (label: string) => {
      const texts = (await toggle(root, refresh, label)).map(textOf);
      await toggle(root, refresh, label);
      return texts;
    };
    expect(await options('Year')).toEqual(['2026', '2025']);
    const months = await options('Month');
    expect([months.length, months[0], months[11]]).toEqual([12, 'January', 'December']);
    expect(await options('Account')).toEqual(['Tagesgeld Urlaub', 'Spardose']);
    expect(await options('Savings goal')).toEqual(['Urlaub Portugal', 'Auto']);
  });

  it('changes the list at once and keeps the focus on the filter', async () => {
    const { root, refresh } = await openList('?page=1', '', someBookings(1), { goals });
    tick(await toggle(root, refresh, 'Year'), '2025');
    const before = document.activeElement;
    await refresh();
    expect(url()).toBe('/transactions?year=2025');
    await answerBookings('year=2025&', someBookings(2));
    await refresh();
    expect(document.activeElement).toBe(before);
    expect(chosen(root, 'Year')).toBe('2025');
    // The panel is still open for another one.
    tick([...filter(root, 'Year').querySelectorAll<HTMLElement>('pn-checkbox')], '2026');
    await refresh();
    expect(url()).toBe('/transactions?year=2025&year=2026');
    await answerBookings('year=2025&year=2026&', someBookings(3));
    await refresh();
    expect(chosen(root, 'Year')).toBe('2 selected');
  });

  it('offers only goals on the chosen accounts and drops another one', async () => {
    const { root, refresh } = await openList(
      `?goalId=${GOAL_ID}&goalId=${CAR}`,
      `goalId=${GOAL_ID}&goalId=${CAR}&`,
      someBookings(1),
      { goals },
    );
    tick(await toggle(root, refresh, 'Account'), 'Spardose');
    await refresh();
    expect(url()).toBe(`/transactions?accountId=${CASH}&goalId=${CAR}`);
    await answerBookings(`accountId=${CASH}&goalId=${CAR}&`, someBookings(1));
    await refresh();
    expect(chosen(root, 'Savings goal')).toBe('Auto');
    expect((await toggle(root, refresh, 'Savings goal')).map(textOf)).toEqual(['Auto']);
  });

  it('counts the filters behind “Filters” and keeps them open', async () => {
    const { root, refresh } = await openList(
      `?year=2026&month=11&month=12&accountId=${SAVINGS_ID}`,
      `year=2026&month=11&month=12&accountId=${SAVINGS_ID}&`,
      someBookings(1),
      { goals },
    );
    const bar = () => button(root, 'Filters · 2')!;
    expect(bar().getAttribute('aria-expanded')).toBe('false');
    bar().click();
    await refresh();
    expect(bar().getAttribute('aria-expanded')).toBe('true');
    // Also when the user comes back from S05.
    expect(TestBed.inject(BookingLink).filtersOpen()).toBe(true);
  });

  it('has no filter for accounts the user cannot see', async () => {
    const user = withHouseholds(
      me({}, 'en'),
      [sharedSummary({ role: 'member', canEdit: false })],
      SHARED_ID,
      { shareBalances: false },
    );
    const { root } = await openList('', '', someBookings(1), {
      user,
      goals: [goalInfo({ householdId: SHARED_ID, accountId: null })],
    });
    expect(labels(root)).toEqual(['Year', 'Month', 'Savings goal']);
  });
});
