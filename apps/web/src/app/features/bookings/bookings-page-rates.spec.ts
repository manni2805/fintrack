import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode, type RateInfo } from '@fintrack/shared';
import { NOW, accountInfo, goalInfo } from '../../../testing/accounts';
import {
  answerBookings,
  answerChoices,
  openList,
  someBookings,
} from '../../../testing/booking-list';
import { rateInfo } from '../../../testing/goals';
import {
  PRIVATE_ID,
  SHARED_ID,
  answerRefresh,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  button,
  click,
  failWith,
  http,
  me,
  openSignedIn,
  provideTestApp,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { CLOCK } from '../../core/clock';

const CAR = '0193c000-0000-7000-8000-0000000000a2';
const MONTHLY = rateInfo().id;
const WEEKLY = '0193c000-0000-7000-8000-0000000000c2';
const OLD = '0193c000-0000-7000-8000-0000000000c3';
const GONE = '0193c000-0000-7000-8000-0000000000cf';
const RATES = `/api/households/${PRIVATE_ID}/rates`;

const goals = [goalInfo(), goalInfo({ id: CAR, name: 'Auto' })];
/** In the order of the API: active first, then ended. */
const rates = [
  rateInfo(),
  rateInfo({ id: WEEKLY, goalId: CAR, amountCents: 1_000, rhythm: { type: 'weekly' } }),
  rateInfo({ id: OLD, amountCents: 2_000, status: 'ended', nextDate: null }),
];

describe('S08 the savings rate filter', () => {
  const provide = (answer: RateInfo[] | 'backend') =>
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ routes, accounts: [accountInfo()], years: 'backend', rates: answer }),
        { provide: CLOCK, useValue: () => NOW },
      ],
    });
  afterEach(() => http().verify());

  const url = () => TestBed.inject(Router).url;
  const filter = (root: HTMLElement, label = 'Savings rate') =>
    [...root.querySelectorAll<HTMLElement>('pn-multi-select')].find(
      (one) => textOf(one.querySelector('.pn-field-label')) === label,
    );
  const trigger = (root: HTMLElement, label?: string) =>
    filter(root, label)!.querySelector<HTMLButtonElement>('.pn-multi-trigger')!;
  const options = (root: HTMLElement, label?: string) => [
    ...filter(root, label)!.querySelectorAll<HTMLElement>('pn-checkbox'),
  ];
  const tick = (option?: HTMLElement) =>
    option?.querySelector<HTMLElement>('input, [role="checkbox"]')?.click();

  it('names the goal, the amount and the rhythm; ended ones are marked and last', async () => {
    provide(rates);
    const { root, refresh } = await openList('', '', someBookings(1), { goals });
    expect(textOf(trigger(root))).toBe('All');
    trigger(root).click();
    await refresh();
    expect(options(root).map(textOf)).toEqual([
      'Urlaub Portugal · €45.00 monthly',
      'Auto · €10.00 weekly',
      'Urlaub Portugal · €20.00 monthly · Ended',
    ]);
    tick(options(root)[2]);
    await refresh();
    expect(url()).toBe(`/transactions?rate=${OLD}`);
    await answerBookings(`rateId=${OLD}&`, someBookings(2));
    await refresh();
    expect(textOf(trigger(root))).toBe('Urlaub Portugal · €20.00 monthly · Ended');
    expect(button(root, 'Filters · 1')).toBeDefined();
  });

  it('adds the first deposit only to rates that would look the same', async () => {
    const twin = rateInfo({ id: OLD, startDate: '2026-06-15' });
    provide([rateInfo({ startDate: '2026-01-28' }), twin, rates[1]!]);
    const { root, refresh } = await openList('', '', someBookings(1), { goals });
    trigger(root).click();
    await refresh();
    expect(options(root).map(textOf)).toEqual([
      'Urlaub Portugal · €45.00 monthly · from 28 January',
      'Urlaub Portugal · €45.00 monthly · from 15 June',
      'Auto · €10.00 weekly',
    ]);
  });

  it('takes several from the address and drops an unknown one', async () => {
    provide(rates);
    const { root } = await openList(
      `?rate=${MONTHLY}&rate=${GONE}&rate=${WEEKLY}`,
      `rateId=${MONTHLY}&rateId=${WEEKLY}&`,
      someBookings(1),
      { goals },
    );
    expect(textOf(trigger(root))).toBe('2 selected');
  });

  it('offers only the rates of the chosen goals and drops another one', async () => {
    provide(rates);
    const { root, refresh } = await openList(
      `?rate=${MONTHLY}&rate=${WEEKLY}`,
      `rateId=${MONTHLY}&rateId=${WEEKLY}&`,
      someBookings(1),
      { goals },
    );
    trigger(root, 'Savings goal').click();
    await refresh();
    tick(options(root, 'Savings goal').find((option) => textOf(option) === 'Auto'));
    await refresh();
    expect(url()).toBe(`/transactions?goalId=${CAR}&rate=${WEEKLY}`);
    await answerBookings(`goalId=${CAR}&rateId=${WEEKLY}&`, someBookings(1));
    await refresh();
    trigger(root).click();
    await refresh();
    expect(options(root).map(textOf)).toEqual(['Auto · €10.00 weekly']);
  });

  it('is disabled while the chosen goals have no rates', async () => {
    provide([rates[0]!]);
    const { root } = await openList(`?goalId=${CAR}`, `goalId=${CAR}&`, someBookings(1), { goals });
    expect(trigger(root).disabled).toBe(true);
  });

  it('is not there in a household without rates', async () => {
    provide([]);
    const { root } = await openList(`?rate=${MONTHLY}`, '', someBookings(1), { goals });
    expect(filter(root)).toBeUndefined();
  });

  it('is neither there nor asked for without the right to see the rates', async () => {
    provide('backend');
    const user = withHouseholds(
      me({}, 'en'),
      [sharedSummary({ role: 'member', canEdit: true })],
      SHARED_ID,
      { shareRates: false },
    );
    const { root } = await openList(`?rate=${MONTHLY}`, '', someBookings(1), {
      user,
      goals: [goalInfo({ householdId: SHARED_ID })],
    });
    expect(filter(root)).toBeUndefined();
  });

  it('waits for the rates only when the address names one', async () => {
    provide('backend');
    const { root, refresh } = await openList('', '', someBookings(1), { goals });
    expect(filter(root)).toBeUndefined();
    http().expectOne(RATES).flush(rates);
    await refresh();
    expect(filter(root)).toBeDefined();
  });

  it('offers to try again when a rate of the address cannot be checked', async () => {
    provide('backend');
    const { root, refresh } = await openSignedIn(`/transactions?rate=${MONTHLY}`);
    await answerChoices({ goals });
    await refresh();
    expect(root.querySelector('ft-load-problem')).toBeNull();
    failWith(RATES, 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    click(root, 'Retry');
    await refresh();
    http().expectOne(RATES).flush(rates);
    await answerChoices({ goals });
    await refresh();
    await answerBookings(`rateId=${MONTHLY}&`, someBookings(1));
  });

  it('does not say “Not found” to a member without accounts while the rates are read', async () => {
    provide('backend');
    const user = withHouseholds(
      me({}, 'en'),
      [sharedSummary({ role: 'member', canEdit: false })],
      SHARED_ID,
      { shareBalances: false },
    );
    const { root, refresh } = await openSignedIn(`/transactions?rate=${MONTHLY}`, null, user);
    const shared = goalInfo({ householdId: SHARED_ID, accountId: null });
    await answerChoices({ goals: [shared] }, SHARED_ID);
    await refresh();
    expect(root.querySelector('ft-load-problem')).toBeNull();
    http().expectOne(`/api/households/${SHARED_ID}/rates`).flush(rates);
    await refresh();
    await answerBookings(`rateId=${MONTHLY}&`, someBookings(1), 1, SHARED_ID);
  });

  it('drops a rate that was deleted meanwhile', async () => {
    provide('backend');
    const { root, refresh } = await openSignedIn(`/transactions?rate=${MONTHLY}`);
    await answerChoices({ goals });
    http().expectOne(RATES).flush(rates);
    await refresh();
    failWith(
      `/api/households/${PRIVATE_ID}/bookings?rateId=${MONTHLY}&page=1&pageSize=10`,
      404,
      ErrorCode.NOT_FOUND,
    );
    await answerRefresh(me({}, 'en'));
    await refresh();
    await answerChoices({ goals });
    http().expectOne(RATES).flush([rates[1]]);
    await refresh();
    await answerBookings('', someBookings(1));
    await refresh();
    expect(root.querySelector('ft-load-problem')).toBeNull();
    expect(textOf(trigger(root))).toBe('All');
  });
});
