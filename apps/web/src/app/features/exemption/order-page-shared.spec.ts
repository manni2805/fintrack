import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode, type ExemptionUsageInfo, type HouseholdSharing } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import {
  NOW,
  PERSONS_URL,
  SHARED_YEARS_URL,
  YEARS_URL,
  alex,
  orderInfo,
  orderUrl,
  sam,
  sharedBy,
  summaryOf,
  usageInfo,
  usagePage,
  usagesUrl,
  withOrders,
  yearInfo,
  yearUrl,
} from '../../../testing/exemption';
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
  answerCsrf,
  button,
  failWith,
  http,
  me,
  openSignedIn,
  provideTestApp,
  settle,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { CLOCK } from '../../core/clock';

const HOUSEHOLDS = [privateSummary(), sharedSummary()];
const signedIn = (active: string, sharing: Partial<HouseholdSharing> = {}) =>
  withHouseholds(me({}, 'en'), HOUSEHOLDS, active, sharing);
const order = orderInfo({ usedCents: 41_185 });
const own = withOrders(yearInfo(2026), [order]);
const theirs = sharedBy('Kim', withOrders(yearInfo(2026, [sam]), [order]));

describe('S10 exemption order in a shared household', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [...provideTestApp({ routes }), { provide: CLOCK, useValue: () => NOW }],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  const start = (active: string) =>
    openSignedIn(`/exemption/orders/${order.id}`, null, signedIn(active));
  const answerOrder = (year: typeof own) =>
    http()
      .expectOne(orderUrl(order.id))
      .flush({ ...year.orders[0]!, exemptionYearId: year.id });
  const answerUsages = (year: typeof own, items: ExemptionUsageInfo[]) =>
    http()
      .expectOne(`${usagesUrl(year.id)}?orderId=${order.id}&page=1&pageSize=10`)
      .flush(usagePage(items));

  /** Opens an order that is shared into the active household. */
  async function open(year = theirs, items = [usageInfo()]) {
    const page = await start(SHARED_ID);
    http()
      .expectOne(SHARED_YEARS_URL)
      .flush([summaryOf(year)]);
    answerOrder(year);
    await page.refresh();
    http().expectOne(yearUrl(year.id)).flush(year);
    await page.refresh();
    answerUsages(year, items);
    await page.refresh();
    return page;
  }

  /** Nothing on the page may lead to a change: the API would answer 404. */
  function expectReadOnly(root: HTMLElement) {
    expect(root.querySelector('button[aria-label="More actions"]')).toBeNull();
    expect(root.querySelector('[aria-haspopup="dialog"]:not(ft-household-switcher *)')).toBeNull();
    expect(button(root, 'Add usage')).toBeUndefined();
    expect(root.querySelector('ft-usage-list button')).toBeNull();
  }

  it('shows the order and its usages, which open nothing', async () => {
    const { root } = await open();
    expect(textOf(root.querySelector('ft-shared-banner'))).toBe('View only. Shared by Kim.');
    expect(textOf(root)).toContain('Tax exemption 2026 · Sam');
    expect(textOf(root.querySelector('ft-usage-list pn-list-row'))).toContain('Interest Q1');
    expect(textOf(root)).toContain('All usages');
    expectReadOnly(root);
  });

  it('shows the user’s own as shared there, not as something to change', async () => {
    const { root } = await open(own);
    expect(textOf(root.querySelector('ft-shared-banner'))).toContain('Shared by you.');
    expectReadOnly(root);
  });

  it('does not ask for usages where there are none', async () => {
    const { root } = await open(theirs, []);
    expect(textOf(root.querySelector('pn-empty-state'))).toBe('No usage yet');
  });

  it('opens a link in the household where the order is shared', async () => {
    const { root, refresh } = await start(PRIVATE_ID);
    http().expectOne(PERSONS_URL).flush([alex]);
    http().expectOne(YEARS_URL).flush([]);
    answerOrder(theirs);
    await settle();
    http()
      .expectOne(SHARED_YEARS_URL)
      .flush([summaryOf(theirs)]);
    await answerCsrf();
    await answerSwitch(signedIn(SHARED_ID));
    await refresh();
    http()
      .expectOne(SHARED_YEARS_URL)
      .flush([summaryOf(theirs)]);
    await refresh();
    http().expectOne(yearUrl(theirs.id)).flush(theirs);
    await refresh();
    answerUsages(theirs, []);
    await refresh();
    expect(textOf(root.querySelector('ft-shared-banner'))).toContain('Shared by Kim');
    expectReadOnly(root);
  });

  it('does not exist when it is shared in none of the user’s households', async () => {
    const { root, refresh } = await start(PRIVATE_ID);
    http().expectOne(PERSONS_URL).flush([alex]);
    http().expectOne(YEARS_URL).flush([]);
    answerOrder(theirs);
    await settle();
    http().expectOne(SHARED_YEARS_URL).flush([]);
    await refresh();
    expect(textOf(root.querySelector('ft-load-problem'))).toContain('Not found');
    expect(textOf(root)).not.toContain('ING');
  });

  it('does not exist once the share has ended, and says nothing about why', async () => {
    const { root, refresh } = await start(SHARED_ID);
    http().expectOne(SHARED_YEARS_URL).flush([]);
    failWith(orderUrl(order.id), 404, ErrorCode.NOT_FOUND);
    await answerRefresh(signedIn(SHARED_ID));
    await refresh();
    expect(textOf(root.querySelector('ft-load-problem'))).toBe(
      'Not found This doesn’t exist, or you can’t see it. Back',
    );
  });

  it('is left with a message when the household switches the tax exemption off', async () => {
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    const { refresh } = await start(SHARED_ID);
    http()
      .expectOne(SHARED_YEARS_URL)
      .flush([summaryOf(theirs)]);
    failWith(orderUrl(order.id), 404, ErrorCode.NOT_FOUND);
    await answerRefresh(signedIn(SHARED_ID, { shareExemption: false }));
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/');
    expect(toast).toHaveBeenCalledOnce();
  });
});
