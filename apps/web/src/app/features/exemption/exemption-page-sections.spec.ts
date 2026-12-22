import { TestBed } from '@angular/core/testing';
import { ErrorCode, type MeResponse, type PageViews, pageViews } from '@fintrack/shared';
import {
  ALLOWANCES_URL,
  NOW,
  PERSONS_URL,
  SHARED_YEARS_URL,
  YEARS_URL,
  alex,
  orderInfo,
  sam,
  sharedBy,
  summaryOf,
  withOrders,
  yearInfo,
  yearUrl,
} from '../../../testing/exemption';
import {
  PRIVATE_ID,
  SHARED_ID,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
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
import { CLOCK } from '../../core/clock';

const GET = { method: 'GET', url: '/api/me/preferences' };
const PATCH = { method: 'PATCH', url: '/api/me/preferences' };
const ALL_OFF = { distribution: false, usage: false, orders: false };
const own = withOrders(yearInfo(2026), [orderInfo({ usedCents: 20_000 })]);
const theirs = sharedBy('Kim', withOrders(yearInfo(2026, [sam]), [orderInfo()]));
const inShared = (): MeResponse =>
  withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], SHARED_ID);
const chosen = (exemption: Partial<PageViews['exemption']>, id = PRIVATE_ID) => ({
  [id]: pageViews({ exemption }),
});

/** B23 on S09: which sections of the tax exemption the user sees in a household. */
describe('S09 the visible sections', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ routes, pageViews: 'backend' }),
        { provide: CLOCK, useValue: () => NOW },
      ],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().match(ALLOWANCES_URL);
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((sheet) => sheet.remove());
  });

  /** Opens the page and answers everything but the choice. */
  async function openWaiting(year = own, user = me({}, 'en')) {
    const page = await openSignedIn('/exemption', null, user);
    if (user.activeHouseholdId === SHARED_ID) {
      http()
        .expectOne(SHARED_YEARS_URL)
        .flush([summaryOf(year)]);
    } else {
      http().expectOne(PERSONS_URL).flush([alex]);
      http()
        .expectOne(YEARS_URL)
        .flush([summaryOf(year)]);
    }
    await page.refresh();
    if (year.orders.length > 0) http().expectOne(yearUrl(year.id)).flush(year);
    await page.refresh();
    return page;
  }
  async function open(views: Record<string, PageViews>, year = own, user = me({}, 'en')) {
    const page = await openWaiting(year, user);
    http().expectOne(GET).flush({ pageViews: views });
    await page.refresh();
    return page;
  }
  const titles = (root: HTMLElement) => [...root.querySelectorAll('section h2')].map(textOf);
  const more = (root: HTMLElement) =>
    root.querySelector<HTMLButtonElement>('button[aria-label="More actions"]');
  const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet')!;
  const switches = () => [...sheet().querySelectorAll<HTMLButtonElement>('[role="switch"]')];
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
  /** “Done”, and what the API answers then: the change and the choice read again. */
  const save = async (refresh: () => Promise<void>, views: Record<string, PageViews>) => {
    await refresh();
    click(sheet(), 'Done');
    await answerCsrf();
    const request = http().expectOne(PATCH);
    request.flush({ pageViews: views });
    await settle();
    http().expectOne(GET).flush({ pageViews: views });
    await refresh();
    return request.request.body as unknown;
  };

  it.each<[keyof PageViews['exemption'], string[]]>([
    ['distribution', ['Usage', 'Orders']],
    ['usage', ['Distribution', 'Orders']],
    ['orders', ['Distribution', 'Usage']],
  ])('leaves out “%s” when it is switched off', async (section, left) => {
    const { root } = await open(chosen({ [section]: false }));
    expect(titles(root)).toEqual(left);
  });

  it('still offers “Add order” in “…” when “Orders” is switched off', async () => {
    const { root, refresh } = await open(chosen({ orders: false }));
    expect(button(root, 'Add order')).toBeFalsy();
    expect((await menu(root, refresh)).map(textOf)).toContain('Add order');
  });

  it('is chosen in the sheet, for every year and holder', async () => {
    const { root, refresh } = await open({});
    await openView(root, refresh);
    expect(textOf(sheet())).toContain('Choose what appears on the tax exemption page.');
    expect(textOf(sheet())).toContain('only to you and the household “Private”');
    expect(switches().map((one) => one.getAttribute('aria-label'))).toEqual([
      'Distribution',
      'Usage',
      'Orders',
    ]);
    toggle('Usage');
    expect(await save(refresh, chosen({ usage: false }))).toEqual({
      pageViews: { [PRIVATE_ID]: { exemption: { usage: false } } },
    });
    expect(titles(root)).toEqual(['Distribution', 'Orders']);
    expect(document.activeElement).toBe(more(root));
  });

  it('is the only action in a shared household, and stored for that one', async () => {
    const { root, refresh } = await open({}, theirs, inShared());
    expect((await menu(root, refresh)).map(textOf)).toEqual(['View']);
    more(root)?.click();
    await refresh();
    await openView(root, refresh);
    expect(textOf(sheet())).toContain('the household “Wir zwei”');
    toggle('Distribution');
    expect(await save(refresh, chosen({ distribution: false }, SHARED_ID))).toEqual({
      pageViews: { [SHARED_ID]: { exemption: { distribution: false } } },
    });
    expect(titles(root)).toEqual(['Usage', 'Orders']);
    expect(textOf(root.querySelector('pn-banner'))).toContain('View only. Shared by Kim.');
  });

  it('says so when everything is switched off, and offers “View”', async () => {
    const { root, refresh } = await open(chosen(ALL_OFF, SHARED_ID), theirs, inShared());
    const empty = root.querySelector('pn-empty-state')!;
    expect(textOf(empty)).toBe('Nothing selected Choose under “View” what appears here. View');
    expect(titles(root)).toEqual([]);
    // The banner is no section.
    expect(textOf(root.querySelector('pn-banner'))).toContain('Shared by Kim');
    button(empty, 'View')?.focus();
    click(empty, 'View');
    await refresh();
    toggle('Orders');
    await save(refresh, chosen({ ...ALL_OFF, orders: true }, SHARED_ID));
    expect(titles(root)).toEqual(['Orders']);
    // The button that opened the sheet is gone.
    expect(document.activeElement).toBe(more(root));
  });

  it('keeps the pickers and the text of a year without orders', async () => {
    const { root } = await open(chosen(ALL_OFF), withOrders(yearInfo(2026), []));
    expect(textOf(root.querySelector('pn-empty-state'))).toContain('No tax exemption orders yet');
    expect(textOf(root)).not.toContain('Nothing selected');
    expect(root.querySelector('.ft-exemption-pickers')).not.toBeNull();
  });

  it('shows no section before the choice is known', async () => {
    const { root, refresh } = await openWaiting();
    expect(root.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(titles(root)).toEqual([]);
    http()
      .expectOne(GET)
      .flush({ pageViews: chosen({ orders: false }) });
    await refresh();
    expect(titles(root)).toEqual(['Distribution', 'Usage']);
    expect(root.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('shows the defaults when the choice cannot be read', async () => {
    const { root, refresh } = await openWaiting();
    failWith(GET, 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    expect(titles(root)).toEqual(['Distribution', 'Usage', 'Orders']);
    expect(root.querySelector('ft-load-problem')).toBeNull();
  });
});
