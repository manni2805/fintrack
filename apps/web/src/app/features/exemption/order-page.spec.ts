import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import {
  ErrorCode,
  type ExemptionOrderInfo,
  type ExemptionUsageInfo,
  type ExemptionYearInfo,
} from '@fintrack/shared';
import { PnDialog } from '@manni2805/pane/dialog';
import {
  AUTUMN,
  NOW,
  PERSONS_URL,
  SHARED_YEARS_URL,
  YEARS_URL,
  alex,
  orderInfo,
  orderUrl,
  sam,
  summaryOf,
  usageInfo,
  usagePage,
  usageUrl,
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
  LEVEL_1,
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
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { CLOCK } from '../../core/clock';

const ing = orderInfo({ amountCents: 50_000, usedCents: 41_185 });
const usage = usageInfo();
const BANKS_URL = `/api/households/${PRIVATE_ID}/exemption-banks`;

describe('S10 exemption order', () => {
  let now = NOW;
  beforeEach(() => {
    now = NOW;
    TestBed.configureTestingModule({
      providers: [...provideTestApp({ routes }), { provide: CLOCK, useValue: () => now }],
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  const listUrl = (yearId: string, orderId = ing.id) =>
    `${usagesUrl(yearId)}?orderId=${orderId}&page=1&pageSize=10`;

  async function open({
    order = ing,
    year = yearInfo(2026),
    items = [usage],
    user = me({}, 'en'),
  }: {
    order?: ExemptionOrderInfo;
    year?: ExemptionYearInfo;
    items?: ExemptionUsageInfo[];
    user?: ReturnType<typeof me>;
  } = {}) {
    const detail = withOrders(year, [{ ...order, exemptionYearId: year.id }]);
    const page = await openSignedIn(`/exemption/orders/${order.id}`, null, user);
    http().expectOne(PERSONS_URL).flush([alex, sam]);
    http()
      .expectOne(YEARS_URL)
      .flush([summaryOf(detail)]);
    http().expectOne(orderUrl(order.id)).flush(detail.orders[0]!);
    await page.refresh();
    http().expectOne(yearUrl(year.id)).flush(detail);
    await page.refresh();
    http().expectOne(listUrl(year.id, order.id)).flush(usagePage(items));
    await page.refresh();
    /** What the page reads again after a change of a usage. */
    const answerChange = async (after: ExemptionOrderInfo, usages: ExemptionUsageInfo[]) => {
      await settle();
      http().expectOne(listUrl(year.id, order.id)).flush(usagePage(usages));
      http()
        .expectOne(yearUrl(year.id))
        .flush(withOrders(year, [{ ...after, exemptionYearId: year.id }]));
      await page.refresh();
    };
    return { ...page, detail, answerChange };
  }

  const url = () => TestBed.inject(Router).url;
  const back = (root: HTMLElement) =>
    root.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click();
  const rows = (root: HTMLElement) =>
    [...root.querySelectorAll('ft-usage-list pn-list-row')].map((row) =>
      ['.pn-row-title', '.pn-row-sub', '.pn-row-value'].map((part) =>
        textOf(row.querySelector(part)),
      ),
    );
  const stats = (root: HTMLElement) => [...root.querySelectorAll('pn-stat')].map(textOf);
  const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet') as HTMLElement;
  async function menu(root: HTMLElement, refresh: () => Promise<void>) {
    root.querySelector<HTMLButtonElement>('button[aria-label="More actions"]')?.click();
    await refresh();
    return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  }
  const choose = async (root: HTMLElement, refresh: () => Promise<void>, label: string) => {
    (await menu(root, refresh)).find((item) => textOf(item) === label)?.click();
    await refresh();
  };

  it('shows the bank, the holder and how much of the order is used', async () => {
    const { root } = await open({ year: yearInfo(2026, [alex, sam]) });
    expect([...root.querySelectorAll(LEVEL_1)].map(textOf)).toEqual(['ING']);
    expect(textOf(root)).toContain('Tax exemption 2026 · Alex & Sam');
    const card = root.querySelector('pn-card');
    expect(textOf(card)).toContain('Used 2026');
    expect(textOf(card)).toContain('€411.85');
    expect(textOf(card)).toContain('of the €500.00 order');
    expect(textOf(card)).toContain('Almost used up');
    const bar = card?.querySelector('[role="progressbar"]');
    expect(bar?.getAttribute('aria-label')).toBe('Used of the order at ING');
    expect(bar?.getAttribute('aria-valuenow')).toBe('41185');
    // Rounded down, as the notification at 80 % does it.
    expect(stats(root)).toEqual(['Order€500.00', 'Used in %82%', 'Still free€88.15']);
  });

  it('has plain buttons in the glass capsule of the header, as every page', async () => {
    const { root } = await open();
    const buttons = [...root.querySelectorAll('ft-page-header pn-icon-group .pn-icbtn')];
    expect(buttons.map((one) => one.classList.contains('pn-icbtn-plain'))).toEqual([true, true]);
  });

  it('lists the newest usages of the order', async () => {
    const { root } = await open({ items: [usage, { ...usage, id: 'u2', note: null }] });
    expect(rows(root)).toEqual([
      ['Interest Q1', '31 March', '€96.40'],
      ['Usage', '31 March', '€96.40'],
    ]);
  });

  it('leads to all usages of the order, with the filters of S12', async () => {
    const { root, refresh } = await open();
    expect((await menu(root, refresh)).map(textOf)).toEqual([
      'Edit order',
      'Add usage',
      'All usages',
    ]);
    [...root.querySelectorAll<HTMLElement>('pn-list-row')]
      .find((row) => textOf(row).startsWith('All usages'))
      ?.querySelector('button')
      ?.click();
    await refresh();
    expect(url()).toBe(`/exemption/usage?year=2026&holder=holder-alex&order=${ing.id}`);
    // S12 reads everything again.
    http().match(() => true);
  });

  it('explains what to enter when there is no usage', async () => {
    const { root } = await open({ order: { ...ing, usedCents: 0 }, items: [] });
    expect(textOf(root.querySelector('ft-usage-list'))).toContain('No usage yet');
    expect(button(root, 'Add usage')).toBeDefined();
    expect(root.querySelector('pn-badge')).toBeNull();
  });

  it('offers no usage before the tax year has started, and says from when', async () => {
    now = AUTUMN;
    const { root, refresh } = await open({
      order: { ...ing, usedCents: 0 },
      year: yearInfo(2027),
      items: [],
    });
    expect(textOf(root)).toContain('You can enter usages from 1 January 2027.');
    expect(button(root, 'Add usage')).toBeUndefined();
    expect((await menu(root, refresh)).map(textOf)).toEqual(['Edit order']);
  });

  it('adds a usage and shows it with the new sums', async () => {
    const { root, refresh, answerChange } = await open();
    click(root, 'Add usage');
    await refresh();
    http()
      .expectOne(yearUrl(yearInfo(2026).id))
      .flush(withOrders(yearInfo(2026), [ing]));
    await refresh();
    expect(textOf(sheet())).toContain('ING · €411.85 of €500.00 used so far');
    typeInto(sheet(), 'amount', '88.15');
    await refresh();
    click(sheet(), 'Add usage');
    await answerCsrf();
    const added = { ...usage, id: 'u2', amountCents: 8_815, note: null };
    http()
      .expectOne({ method: 'POST', url: `${orderUrl(ing.id)}/usages` })
      .flush(added);
    await answerChange({ ...ing, usedCents: 50_000 }, [added, usage]);
    expect(textOf(root.querySelector('pn-card'))).toContain('Used up');
    expect(rows(root)).toHaveLength(2);
    await vi.waitFor(() => expect(document.activeElement).not.toBe(document.body));
  });

  it('opens a usage, and keeps the focus on the page when it is deleted there', async () => {
    vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(true);
    const { root, refresh, detail, answerChange } = await open();
    root.querySelector<HTMLElement>('ft-usage-list pn-list-row button')?.focus();
    root.querySelector<HTMLElement>('ft-usage-list pn-list-row button')?.click();
    await refresh();
    http().expectOne(yearUrl(detail.id)).flush(detail);
    http().expectOne(usageUrl(usage.id)).flush(usage);
    await refresh();
    expect(textOf(sheet())).toContain('Edit usage');
    click(sheet(), 'Delete usage');
    await answerCsrf();
    http()
      .expectOne({ method: 'DELETE', url: usageUrl(usage.id) })
      .flush(null);
    await answerChange({ ...ing, usedCents: 31_545 }, []);
    expect(textOf(root)).toContain('No usage yet');
    await vi.waitFor(() => expect(document.activeElement).not.toBe(document.body));
  });

  describe('“Edit order”', () => {
    async function edit(opened: Awaited<ReturnType<typeof open>>) {
      await choose(opened.root, opened.refresh, 'Edit order');
      http().expectOne('/api/exemption-allowances').flush([]);
      http().expectOne(BANKS_URL).flush({ bankKeys: [] });
      http().expectOne(yearUrl(opened.detail.id)).flush(opened.detail);
      await opened.refresh();
    }

    it('changes it; the page follows', async () => {
      const opened = await open();
      await edit(opened);
      typeInto(sheet(), 'amount', '600');
      await opened.refresh();
      click(sheet(), 'Save changes');
      await answerCsrf();
      const changed = { ...ing, amountCents: 60_000 };
      http()
        .expectOne({ method: 'PATCH', url: orderUrl(ing.id) })
        .flush(changed);
      await settle();
      http()
        .expectOne(yearUrl(opened.detail.id))
        .flush(withOrders(yearInfo(2026), [changed]));
      await opened.refresh();
      expect(stats(opened.root)[0]).toBe('Order€600.00');
    });

    it('leaves the page after it was deleted', async () => {
      vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(true);
      const opened = await open({ order: { ...ing, usedCents: 0 }, items: [] });
      await edit(opened);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      click(sheet(), 'Delete order');
      await answerCsrf();
      http()
        .expectOne({ method: 'DELETE', url: orderUrl(ing.id) })
        .flush(null);
      await settle();
      http()
        .expectOne(yearUrl(opened.detail.id))
        .flush(withOrders(yearInfo(2026), []));
      await opened.refresh();
      expect(navigate).toHaveBeenCalledWith('/exemption?year=2026&holder=holder-alex');
    });
  });

  describe('Back', () => {
    it('leads a direct visit to the year and the holder of the order', async () => {
      const { root } = await open();
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      back(root);
      expect(navigate).toHaveBeenCalledWith('/exemption?year=2026&holder=holder-alex');
    });

    it('leads to the page that opened it, as it was', async () => {
      const year = withOrders(yearInfo(2026), [ing]);
      const page = await openSignedIn('/exemption?year=2026', null, me({}, 'en'));
      const lists = () => {
        http().expectOne(PERSONS_URL).flush([alex]);
        http()
          .expectOne(YEARS_URL)
          .flush([summaryOf(year)]);
      };
      TestBed.inject(Router).setUpLocationChangeListener();
      lists();
      await page.refresh();
      http().expectOne(yearUrl(year.id)).flush(year);
      await page.refresh();
      page.root.querySelector<HTMLElement>('ft-exemption-year pn-list-row button')?.click();
      await page.refresh();
      expect(url()).toBe(`/exemption/orders/${ing.id}`);
      expect(TestBed.inject(Location).getState()).toMatchObject({ fromPage: true });
      lists();
      http().expectOne(orderUrl(ing.id)).flush(ing);
      await page.refresh();
      http().expectOne(yearUrl(year.id)).flush(year);
      await page.refresh();
      http().expectOne(listUrl(year.id)).flush(usagePage([]));
      back(page.root);
      await page.refresh();
      expect(url()).toBe('/exemption?year=2026');
      lists();
      http().match(yearUrl(year.id));
    });
  });

  it('does not exist when the API answers 404', async () => {
    const { root, refresh } = await openSignedIn(`/exemption/orders/${ing.id}`);
    http().expectOne(PERSONS_URL).flush([alex]);
    http().expectOne(YEARS_URL).flush([]);
    failWith(orderUrl(ing.id), 404, ErrorCode.NOT_FOUND);
    await answerRefresh(me({}, 'en'));
    await refresh();
    expect(textOf(root)).toContain('Not found');
    expect(root.querySelector('button[aria-label="More actions"]')).toBeNull();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    back(root);
    expect(navigate).toHaveBeenCalledWith('/exemption');
  });

  it('offers “Retry” when the year cannot be read, and then shows it', async () => {
    const { root, refresh } = await openSignedIn(`/exemption/orders/${ing.id}`);
    const year = withOrders(yearInfo(2026), [ing]);
    http().expectOne(PERSONS_URL).flush([alex]);
    http()
      .expectOne(YEARS_URL)
      .flush([summaryOf(year)]);
    http().expectOne(orderUrl(ing.id)).flush(ing);
    await refresh();
    failWith(yearUrl(year.id), 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    click(root, 'Retry');
    await refresh();
    http().expectOne(orderUrl(ing.id)).flush(ing);
    await refresh();
    http().expectOne(yearUrl(year.id)).flush(year);
    await refresh();
    http().expectOne(listUrl(year.id)).flush(usagePage([]));
    await refresh();
    expect(textOf(root.querySelector('pn-card'))).toContain('€411.85');
  });

  it('switches to the private household first when another one is active', async () => {
    const households = [privateSummary(), sharedSummary()];
    const user = withHouseholds(me({}, 'en'), households, SHARED_ID);
    const { root, refresh } = await openSignedIn(`/exemption/orders/${ing.id}`, null, user);
    http().expectOne(SHARED_YEARS_URL).flush([]);
    http().expectOne(orderUrl(ing.id)).flush(ing);
    await settle();
    await answerCsrf();
    await answerSwitch(withHouseholds(me({}, 'en'), households, PRIVATE_ID));
    await refresh();
    const year = withOrders(yearInfo(2026), [ing]);
    http().expectOne(PERSONS_URL).flush([alex]);
    http()
      .expectOne(YEARS_URL)
      .flush([summaryOf(year)]);
    http().expectOne(yearUrl(year.id)).flush(year);
    await refresh();
    http()
      .expectOne(listUrl(year.id))
      .flush(usagePage([usage]));
    await refresh();
    expect(rows(root)).toHaveLength(1);
  });

  it('says that it is offline and does not offer changes', async () => {
    const { root, refresh } = await open();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await refresh();
    expect(textOf(root.querySelector('pn-banner'))).toContain('You can make changes again');
    expect(button(root, 'Add usage')?.disabled).toBe(true);
    vi.restoreAllMocks();
    window.dispatchEvent(new Event('online'));
  });
});
