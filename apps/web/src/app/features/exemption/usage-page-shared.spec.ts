import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode, type ExemptionYearDetail, type HouseholdSharing } from '@fintrack/shared';
import {
  NOW,
  SHARED_YEARS_URL,
  orderInfo,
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
  SHARED_ID,
  answerRefresh,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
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

const HOUSEHOLDS = [privateSummary(), sharedSummary()];
const inShared = (sharing: Partial<HouseholdSharing> = {}) =>
  withHouseholds(me({}, 'en'), HOUSEHOLDS, SHARED_ID, sharing);
const own = withOrders(yearInfo(2026), [orderInfo({ usedCents: 20_000 })]);
const theirs = sharedBy(
  'Kim',
  withOrders(yearInfo(2026, [sam]), [orderInfo(), orderInfo({ bankKey: 'dkb' })]),
);
const some = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    usageInfo({ id: `u${i + 1}`, note: `Interest ${i + 1}` }),
  );

describe('S12 usage in a shared household', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [...provideTestApp({ routes }), { provide: CLOCK, useValue: () => NOW }],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  async function start(years: ExemptionYearDetail[]) {
    const page = await openSignedIn('/exemption/usage?year=2026', null, inShared());
    http().expectOne(SHARED_YEARS_URL).flush(years.map(summaryOf));
    await page.refresh();
    return page;
  }
  const answerList = (
    year: ExemptionYearDetail,
    items = some(2),
    total = items.length,
    size = 10,
  ) =>
    http()
      .expectOne(`${usagesUrl(year.id)}?page=1&pageSize=${size}`)
      .flush(usagePage(items, { total }));
  async function open(year = theirs, items = some(2), total = items.length) {
    const page = await start([year]);
    http().expectOne(yearUrl(year.id)).flush(year);
    await page.refresh();
    answerList(year, items, total);
    await page.refresh();
    return page;
  }

  /** Nothing on the page may lead to a change: the API would answer 404. */
  function expectReadOnly(root: HTMLElement) {
    expect(root.querySelector('button[aria-label="Add usage"]')).toBeNull();
    expect(root.querySelector('ft-usage-list pn-list-row button')).toBeNull();
  }

  it('lists the usages with the filters; they open nothing', async () => {
    const { root } = await open();
    expect(textOf(root.querySelector('ft-shared-banner'))).toBe('View only. Shared by Kim.');
    expect(textOf(root)).toContain('Tax exemption 2026 · Sam');
    expect(root.querySelectorAll('ft-usage-list pn-list-row')).toHaveLength(2);
    expect(root.querySelectorAll('pn-multi-select')).toHaveLength(2);
    expectReadOnly(root);
  });

  it('shows the user’s own as shared there, not as something to change', async () => {
    const { root } = await open(own);
    expect(textOf(root.querySelector('ft-shared-banner'))).toContain('Shared by you.');
    expectReadOnly(root);
  });

  it('gives the first new usage the focus after “Load more”', async () => {
    const { root, refresh } = await open(theirs, some(10), 12);
    click(root, 'Load more');
    await refresh();
    answerList(theirs, some(12), 12, 20);
    await refresh();
    await vi.waitFor(() => expect(textOf(document.activeElement)).toContain('Interest 11'));
  });

  it('says that nothing is shared', async () => {
    const { root } = await start([]);
    expect(textOf(root.querySelector('pn-empty-state'))).toContain(
      'No tax exemption is shared here',
    );
    expect(textOf(root)).not.toContain('Tax exemption 2026');
    expectReadOnly(root);
  });

  it('is left when the household switches the tax exemption off', async () => {
    const { refresh } = await start([theirs]);
    failWith(yearUrl(theirs.id), 404, ErrorCode.NOT_FOUND);
    const off = inShared({ shareExemption: false });
    await answerRefresh(off);
    failWith(SHARED_YEARS_URL, 404, ErrorCode.NOT_FOUND);
    await answerRefresh(off);
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/');
  });
});
