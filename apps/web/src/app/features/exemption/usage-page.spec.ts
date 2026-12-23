import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import {
  ErrorCode,
  type ExemptionUsageInfo,
  type ExemptionYearDetail,
  type PersonInfo,
} from '@fintrack/shared';
import {
  AUTUMN,
  NOW,
  PERSONS_URL,
  YEARS_URL,
  alex,
  mia,
  orderInfo,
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
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  LEVEL_1,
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
import { FakeWideQuery } from '../../../testing/wide-layout';
import { routes } from '../../app.routes';
import { CLOCK } from '../../core/clock';
import { WIDE_LAYOUT_QUERY } from '../../core/layout/wide-layout';

const ing = orderInfo({ usedCents: 20_000 });
const dkb = orderInfo({ bankKey: 'dkb', usedCents: 5_000 });
const THIS = withOrders(yearInfo(2026), [ing, dkb]);
const LAST = withOrders(yearInfo(2025), [orderInfo({ id: 'old', bankName: 'Bank am Platz' })]);
const some = (count: number, from = 1): ExemptionUsageInfo[] =>
  Array.from({ length: count }, (_, i) =>
    usageInfo({ id: `u${from + i}`, note: `Interest ${from + i}` }),
  );

describe('S12 usage', () => {
  let now = NOW;
  let wide: FakeWideQuery;
  beforeEach(() => {
    now = NOW;
    wide = new FakeWideQuery(false);
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ routes }),
        { provide: CLOCK, useValue: () => now },
        { provide: WIDE_LAYOUT_QUERY, useValue: wide },
      ],
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  const url = () => TestBed.inject(Router).url;
  const answerList = (
    items: ExemptionUsageInfo[],
    {
      year = THIS,
      sent = '',
      page = 'page=1&pageSize=10',
      ...rest
    }: { year?: ExemptionYearDetail; sent?: string; page?: string; total?: number } = {},
  ) =>
    http()
      .expectOne(`${usagesUrl(year.id)}?${sent}${page}`)
      .flush(usagePage(items, { sumCents: 54_180, ...rest }));

  /** Opens S12 up to the year it shows, whose usages are not answered yet. */
  async function start(
    query = '',
    {
      persons = [alex],
      years = [LAST, THIS],
      year = THIS,
    }: { persons?: PersonInfo[]; years?: ExemptionYearDetail[]; year?: ExemptionYearDetail } = {},
  ) {
    const page = await openSignedIn(`/exemption/usage${query}`, null, me({}, 'en'));
    http().expectOne(PERSONS_URL).flush(persons);
    http().expectOne(YEARS_URL).flush(years.map(summaryOf));
    await page.refresh();
    http().expectOne(yearUrl(year.id)).flush(year);
    await page.refresh();
    return page;
  }
  async function open(query = '', items = some(2), sent = '', total = items.length) {
    const page = await start(query);
    answerList(items, { sent, total });
    await page.refresh();
    return page;
  }

  const rows = (root: HTMLElement) =>
    [...root.querySelectorAll('ft-usage-list pn-list-row')].map((row) =>
      ['.pn-row-title', '.pn-row-sub', '.pn-row-value'].map((part) =>
        textOf(row.querySelector(part)),
      ),
    );
  const count = (root: HTMLElement) => textOf(root.querySelector('.ft-booking-list-count'));
  const filters = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('pn-multi-select')];
  const labelOf = (one: HTMLElement) => textOf(one.querySelector('.pn-field-label'));
  const filter = (root: HTMLElement, label: string) =>
    filters(root).find((one) => labelOf(one) === label) as HTMLElement;
  const chosen = (root: HTMLElement, label: string) =>
    textOf(filter(root, label).querySelector('.pn-multi-text'));
  async function tick(
    root: HTMLElement,
    refresh: () => Promise<void>,
    label: string,
    option: string,
  ) {
    filter(root, label).querySelector<HTMLElement>('.pn-multi-trigger')?.click();
    await refresh();
    [...filter(root, label).querySelectorAll<HTMLElement>('pn-checkbox')]
      .find((one) => textOf(one) === option)
      ?.querySelector<HTMLElement>('input, [role="checkbox"]')
      ?.click();
    await refresh();
  }
  const plus = (root: HTMLElement) =>
    root.querySelector<HTMLButtonElement>('pn-icon-group button[aria-label="Add usage"]');
  const segments = (root: HTMLElement) => [
    ...root.querySelectorAll<HTMLElement>('pn-segmented [role="radio"]'),
  ];

  it('lists the usages of the year with their number and sum of the API', async () => {
    const { root } = await open('', [usageInfo(), usageInfo({ id: 'u2', orderId: dkb.id })]);
    expect([...root.querySelectorAll(LEVEL_1)].map(textOf)).toEqual(['Usage']);
    // With one year there is no year to choose, so the line has to name it.
    expect(textOf(root.querySelector('.ft-goal-name'))).toBe('Tax exemption 2026 · Alex');
    expect(count(root)).toBe('2 usages · €541.80');
    expect(rows(root)).toEqual([
      ['Interest Q1', '31 March · ING', '€96.40'],
      ['Interest Q1', '31 March · DKB', '€96.40'],
    ]);
  });

  it('wraps a long line with the bank instead of cutting it', async () => {
    const { root } = await open();
    const list = [...root.querySelectorAll('ft-usage-list pn-list-row')];
    expect(list.map((row) => row.classList.contains('ft-row-sub-wrap'))).toEqual([true, true]);
  });

  it('has plain buttons in the glass capsule of the header, as every page', async () => {
    const { root } = await open();
    const buttons = [...root.querySelectorAll('ft-page-header pn-icon-group .pn-icbtn')];
    expect(buttons.map((one) => one.classList.contains('pn-icbtn-plain'))).toEqual([true, true]);
  });

  describe('the filters', () => {
    it('come from the address', async () => {
      const { root } = await open(
        `?year=2026&holder=holder-alex&order=${dkb.id}&month=3&month=6`,
        some(1),
        `orderId=${dkb.id}&month=2026-03&month=2026-06&`,
      );
      expect(chosen(root, 'Order')).toBe('DKB');
      expect(chosen(root, 'Month')).toBe('2 selected');
      expect(segments(root).map(textOf)).toEqual(['2025', '2026']);
    });

    it('go into the address and change the list at once', async () => {
      const { root, refresh } = await start('?page=2');
      answerList(some(11), { page: 'page=1&pageSize=20' });
      await refresh();
      await tick(root, refresh, 'Order', 'ING');
      expect(url()).toBe(`/exemption/usage?year=2026&holder=holder-alex&order=${ing.id}`);
      answerList(some(1), { sent: `orderId=${ing.id}&` });
      await refresh();
      await tick(root, refresh, 'Month', 'March');
      expect(url()).toContain('&month=3');
      answerList([], { sent: `orderId=${ing.id}&month=2026-03&` });
      await refresh();
      expect(textOf(root.querySelector('ft-usage-list'))).toContain('No results');
      click(root, 'Reset filters');
      await refresh();
      expect(url()).toBe('/exemption/usage?year=2026&holder=holder-alex');
      answerList(some(1));
    });

    it('drop what the year does not have, instead of an error', async () => {
      const { root } = await open(
        `?order=unknown&month=13&month=x&order=${ing.id}`,
        some(1),
        `orderId=${ing.id}&`,
      );
      expect(chosen(root, 'Order')).toBe('ING');
      expect(chosen(root, 'Month')).toBe('All');
    });

    it('drop an order that was deleted meanwhile (404)', async () => {
      const { root, refresh } = await start(`?order=${dkb.id}`);
      failWith(
        `${usagesUrl(THIS.id)}?orderId=${dkb.id}&page=1&pageSize=10`,
        404,
        ErrorCode.NOT_FOUND,
      );
      await answerRefresh(me({}, 'en'));
      http()
        .expectOne(yearUrl(THIS.id))
        .flush(withOrders(yearInfo(2026), [ing]));
      await refresh();
      answerList(some(1));
      await refresh();
      expect(rows(root)).toHaveLength(1);
      expect(textOf(root)).not.toContain('Not found');
    });

    it('keep the months in another year, but not its orders', async () => {
      const { root, refresh } = await open(
        `?order=${ing.id}&month=3`,
        some(1),
        `orderId=${ing.id}&month=2026-03&`,
      );
      segments(root)[0]?.click();
      await refresh();
      expect(url()).toBe('/exemption/usage?year=2025&holder=holder-alex&month=3');
      http().expectOne(yearUrl(LAST.id)).flush(LAST);
      await refresh();
      answerList([], { year: LAST, sent: 'month=2025-03&' });
      await refresh();
      // One order is nothing to choose from.
      expect(filters(root).map(labelOf)).toEqual(['Month']);
    });
  });

  it('shows the holder of the address', async () => {
    const mias = withOrders(yearInfo(2026, [mia]), [orderInfo()]);
    const { root, refresh } = await start('?holder=holder-mia', {
      persons: [alex, mia],
      years: [THIS, mias],
      year: mias,
    });
    answerList(some(1), { year: mias });
    await refresh();
    expect(textOf(root.querySelector('.ft-goal-name'))).toBe('Tax exemption 2026 · Mia');
  });

  it('has a select from four years on', async () => {
    const years = [2023, 2024, 2025, 2026].map((year) => withOrders(yearInfo(year), [ing]));
    const { root, refresh } = await start('', { years, year: years[3] });
    answerList(some(1));
    await refresh();
    expect(segments(root)).toEqual([]);
    expect(root.querySelectorAll('select[name="year"] option')).toHaveLength(4);
  });

  it('loads more below 840 px and gives the first new one the focus', async () => {
    const { root, refresh } = await open('', some(10), '', 12);
    button(root, 'Load more')?.focus();
    click(root, 'Load more');
    await refresh();
    expect(url()).toBe('/exemption/usage?page=2');
    answerList(some(12), { page: 'page=1&pageSize=20', total: 12 });
    await refresh();
    expect(rows(root)).toHaveLength(12);
    expect(textOf(document.activeElement)).toContain('Interest 11');
    expect(button(root, 'Load more')).toBeUndefined();
  });

  it('has pages from 840 px on', async () => {
    wide.resize(true);
    const { root, refresh } = await open('', some(10), '', 12);
    root.querySelector<HTMLElement>('pn-pagination button[aria-label*="2"]')?.click();
    await refresh();
    expect(url()).toBe('/exemption/usage?page=2');
    answerList(some(2, 11), { page: 'page=2&pageSize=10', total: 12 });
    await refresh();
    expect(rows(root).map(([title]) => title)).toEqual(['Interest 11', 'Interest 12']);
  });

  describe('“+”', () => {
    const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet') as HTMLElement;
    const add = async (root: HTMLElement, refresh: () => Promise<void>) => {
      plus(root)?.click();
      await refresh();
      http().expectOne(yearUrl(THIS.id)).flush(THIS);
      await refresh();
    };

    it('asks for the order', async () => {
      const { root, refresh } = await open();
      await add(root, refresh);
      expect(textOf(sheet().querySelector('select'))).toContain('DKB');
    });

    it('has the order when exactly one is filtered', async () => {
      const { root, refresh } = await open(`?order=${dkb.id}`, some(1), `orderId=${dkb.id}&`);
      await add(root, refresh);
      expect(sheet().querySelector('select')).toBeNull();
      expect(textOf(sheet())).toContain('DKB · €50.00 of €500.00 used so far');
    });

    it('is missing before the tax year has started', async () => {
      now = AUTUMN;
      const next = withOrders(yearInfo(2027), [ing]);
      const { root, refresh } = await start('?year=2027', { years: [next], year: next });
      answerList([], { year: next });
      await refresh();
      expect(plus(root)).toBeNull();
      expect(textOf(root)).toContain('You can enter usages from 1 January 2027.');
    });
  });

  it('opens a usage with its own order', async () => {
    const usage = usageInfo({ orderId: dkb.id });
    const { root, refresh } = await open('', [usage]);
    root.querySelector<HTMLElement>('ft-usage-list pn-list-row button')?.click();
    await refresh();
    const sheet = document.body.querySelector('.pn-sheet');
    expect(textOf(sheet)).toContain('Edit usage');
    expect(textOf(sheet)).toContain('DKB · €50.00');
    http().expectOne(yearUrl(THIS.id)).flush(THIS);
    http().expectOne(`/api/exemption-usages/${usage.id}`).flush(usage);
    await settle();
  });

  it('says that there are no orders, and asks for no usages', async () => {
    const { root, refresh } = await openSignedIn('/exemption/usage', null, me({}, 'en'));
    http().expectOne(PERSONS_URL).flush([alex]);
    http().expectOne(YEARS_URL).flush([]);
    await refresh();
    expect(textOf(root)).toContain('No tax exemption orders yet');
    expect(plus(root)).toBeNull();
  });

  it('leads a direct visit back to the year and the holder', async () => {
    const { root } = await open('?year=2026');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    root.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click();
    expect(navigate).toHaveBeenCalledWith('/exemption?year=2026&holder=holder-alex');
  });

  it('does not exist in a shared household that has it switched off, and nothing is asked', async () => {
    const user = withHouseholds(me({}, 'en'), [sharedSummary()], SHARED_ID, {
      shareExemption: false,
    });
    const { root } = await openSignedIn('/exemption/usage', null, user);
    expect(textOf(root)).toContain('Not found');
  });

  it('offers “Retry” when the year cannot be read', async () => {
    const { root, refresh } = await openSignedIn('/exemption/usage', null, me({}, 'en'));
    http().expectOne(PERSONS_URL).flush([alex]);
    http()
      .expectOne(YEARS_URL)
      .flush([summaryOf(THIS)]);
    await refresh();
    failWith(yearUrl(THIS.id), 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    click(root, 'Retry');
    await refresh();
    http().expectOne(PERSONS_URL).flush([alex]);
    http()
      .expectOne(YEARS_URL)
      .flush([summaryOf(THIS)]);
    http().expectOne(yearUrl(THIS.id)).flush(THIS);
    await refresh();
    answerList(some(1));
    await refresh();
    expect(rows(root)).toHaveLength(1);
  });
});
