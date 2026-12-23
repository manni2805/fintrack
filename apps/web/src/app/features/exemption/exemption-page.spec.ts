import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import {
  ErrorCode,
  type ExemptionYearInfo,
  type MeResponse,
  type PersonInfo,
} from '@fintrack/shared';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnToast } from '@manni2805/pane/toast';
import {
  ALLOWANCES,
  ALLOWANCES_URL,
  AUTUMN,
  NOW,
  PERSONS_URL,
  YEARS_URL,
  alex,
  mia,
  orderInfo,
  sam,
  summaryOf,
  usageInfo,
  withOrders,
  yearInfo,
  yearUrl,
} from '../../../testing/exemption';
import {
  PRIVATE_ID,
  SHARED_ID,
  answerRefresh,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import { loadPages } from '../../../testing/load-pages';
import { withoutLoadingStates } from '../../../testing/loading-states';
import {
  LEVEL_1,
  answerCsrf,
  button,
  choose,
  click,
  failWith,
  http,
  me,
  openSignedIn,
  problem,
  provideTestApp,
  settle,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { SessionService } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';

describe('S09 tax exemption', () => {
  loadPages(routes, 'exemption', 'exemption/orders/:id', 'exemption/usage', 'more');
  withoutLoadingStates();
  let now = NOW;
  beforeEach(() => {
    now = NOW;
    TestBed.configureTestingModule({
      providers: [...provideTestApp({ routes }), { provide: CLOCK, useValue: () => now }],
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    // The texts of an empty year ask for the allowances; the specs about them answer.
    http().match(ALLOWANCES_URL);
    http().verify();
  });

  const answer = (persons: PersonInfo[], years: ExemptionYearInfo[]) => {
    http().expectOne(PERSONS_URL).flush(persons);
    http().expectOne(YEARS_URL).flush(years);
  };
  async function open(
    persons: PersonInfo[],
    years: ExemptionYearInfo[],
    { query = '', user = me({}, 'en') }: { query?: string; user?: MeResponse } = {},
  ) {
    const page = await openSignedIn(`/exemption${query}`, null, user);
    answer(persons, years);
    await page.refresh();
    return page;
  }

  const select = (root: HTMLElement, label: string) =>
    [...root.querySelectorAll('pn-select')]
      .find((one) => textOf(one.querySelector('label')) === label)
      ?.querySelector('select');
  const options = (root: HTMLElement, label: string) =>
    [...(select(root, label)?.options ?? [])].map((option) => textOf(option));
  const chosen = (root: HTMLElement, label: string) =>
    textOf(select(root, label)?.selectedOptions[0]);
  const segments = (root: HTMLElement) => [
    ...root.querySelectorAll<HTMLElement>('pn-segmented [role="radio"]'),
  ];
  const subtitle = (root: HTMLElement) =>
    [...root.querySelectorAll('.ft-exemption-sub > span')].map(textOf);
  const url = () => TestBed.inject(Router).url;

  it('is a tab root that says whose allowance of which year it shows', async () => {
    const { root } = await open([alex], []);
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(textOf(root.querySelector('.ft-bar-large h1'))).toBe('Tax exemption');
    expect(subtitle(root)).toEqual(['Saver’s allowance 2026 · Single assessment', 'Alex']);
    // The subtitle comes first, the household link below it.
    const slot = [...(root.querySelector('.ft-bar-large .pn-nav-sub')?.children ?? [])];
    expect(slot.map((e) => e.tagName.toLowerCase())).toEqual(['p', 'ft-household-switcher']);
  });

  it('names both persons of a couple', async () => {
    const { root } = await open([alex, sam], [yearInfo(2026, [alex, sam])]);
    expect(subtitle(root)).toEqual(['Saver’s allowance 2026 · Joint assessment', 'Alex & Sam']);
  });

  it('writes nothing, whoever and whichever year is looked at', async () => {
    const { root, refresh } = await open([alex, sam], [yearInfo(2025)]);
    choose(root, 'For', 'Sam · single');
    await refresh();
    // `verify()` finds any further request, e.g. one that creates a year.
    expect(subtitle(root)).toEqual(['Saver’s allowance 2026 · Single assessment', 'Sam']);
  });

  describe('“For”', () => {
    it('offers the holders and the persons without a year', async () => {
      const { root } = await open([alex, sam, mia], [yearInfo(2026, [alex, sam])]);
      expect(options(root, 'For').slice(0, -1)).toEqual(['Alex & Sam · joint', 'Mia · single']);
      expect(chosen(root, 'For')).toBe('Alex & Sam · joint');
    });

    it('keeps the choice in the address, with the year, as no step of the history', async () => {
      const { root, refresh } = await open([alex, mia], [yearInfo(2025), yearInfo(2025, [mia])]);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
      choose(root, 'For', 'Mia · single');
      await refresh();
      expect(url()).toBe('/exemption?year=2026&holder=holder-mia');
      expect(navigate.mock.calls[0]?.[1]).toMatchObject({ replaceUrl: true });
      expect(subtitle(root)[1]).toBe('Mia');
    });

    it('changes to a year the other holder has', async () => {
      const { root, refresh } = await open([alex, mia], [yearInfo(2023), yearInfo(2026, [mia])], {
        query: '?year=2023',
      });
      expect(subtitle(root)[0]).toContain('2023');
      choose(root, 'For', 'Mia · single');
      await refresh();
      expect(url()).toBe('/exemption?year=2026&holder=holder-mia');
    });
  });

  describe('“Add person …”', () => {
    const POST = { method: 'POST', url: PERSONS_URL };
    const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet');
    const ADD = 'Add person …';
    afterEach(() => document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove()));

    it('opens B32, and cancelling keeps the choice', async () => {
      const { root, refresh } = await open([alex, sam], []);
      expect(options(root, 'For').at(-1)).toBe(ADD);
      choose(root, 'For', 'Sam · single');
      await refresh();
      const before = url();
      choose(root, 'For', ADD);
      await refresh();
      expect(textOf(sheet())).toContain('Add person');
      expect(chosen(root, 'For')).toBe('Sam · single');
      sheet()?.querySelector<HTMLButtonElement>('button[aria-label="Close"]')?.click();
      await refresh();
      expect(chosen(root, 'For')).toBe('Sam · single');
      expect(url()).toBe(before);
      // The same option can be chosen again.
      choose(root, 'For', ADD);
      await refresh();
      expect(chosen(root, 'For')).toBe('Sam · single');
    });

    it('selects the new person in the year shown, which stays empty', async () => {
      now = AUTUMN;
      const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
      const { root, refresh } = await open([alex], [], { query: '?year=2027' });
      choose(root, 'For', ADD);
      await refresh();
      const form = sheet() as HTMLElement;
      typeInto(form, 'name', 'Mia');
      click(form, 'Add person');
      await answerCsrf();
      http().expectOne(POST).flush(mia);
      await refresh();
      expect(url()).toBe(`/exemption?year=2027&holder=${mia.id}`);
      expect(chosen(root, 'For')).toBe('Mia · single');
      expect(textOf(root.querySelector('pn-empty-state'))).toContain('No tax exemption orders yet');
      expect(toast).toHaveBeenCalledWith('“Mia” added', { tone: 'success' });
    });

    it('does not come back when the page was left meanwhile', async () => {
      const { root, refresh } = await open([alex], []);
      choose(root, 'For', ADD);
      await refresh();
      const form = sheet() as HTMLElement;
      typeInto(form, 'name', 'Mia');
      click(form, 'Add person');
      await answerCsrf();
      await TestBed.inject(Router).navigateByUrl('/more');
      http().expectOne(POST).flush(mia);
      await refresh();
      expect(url()).toBe('/more');
    });
  });

  describe('“Edit person”', () => {
    const more = (root: HTMLElement) =>
      root.querySelector<HTMLButtonElement>('button[aria-label="More actions"]');
    const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet') as HTMLElement;
    afterEach(() => document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove()));

    /** What “…” offers. */
    async function menu(root: HTMLElement, refresh: () => Promise<void>) {
      more(root)?.click();
      await refresh();
      const items = [...document.querySelectorAll('[role="menuitem"]')].map(textOf);
      more(root)?.click();
      await refresh();
      return items;
    }

    async function edit(query = `?holder=${mia.id}`) {
      const page = await open([alex, mia], [], { query });
      more(page.root)?.click();
      await page.refresh();
      const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
      expect(items.map(textOf)).toEqual(['Add order', 'Assessment', 'Edit Mia', 'View']);
      items[2]?.click();
      await page.refresh();
      return page;
    }

    it('is there for everybody without an account, also in a couple', async () => {
      const lou = { ...mia, id: '0193c000-0000-7000-8000-00000000000d', name: 'Lou' };
      const years = [yearInfo(2026, [alex, sam]), yearInfo(2026, [mia, lou])];
      const { root, refresh } = await open([alex, sam, mia, lou], years);
      expect(await menu(root, refresh)).toEqual([
        'Add order',
        'Assessment',
        'Show in households',
        'Edit Sam',
        'View',
      ]);
      choose(root, 'For', 'Mia & Lou · joint');
      await refresh();
      expect(await menu(root, refresh)).toEqual([
        'Add order',
        'Assessment',
        'Show in households',
        'Edit Mia',
        'Edit Lou',
        'View',
      ]);
    });

    it('shows a new name everywhere at once', async () => {
      const { root, refresh } = await edit();
      typeInto(sheet(), 'name', 'Mia Lou');
      await refresh();
      click(sheet(), 'Save changes');
      await answerCsrf();
      http()
        .expectOne({ method: 'PATCH', url: `/api/persons/${mia.id}` })
        .flush({ ...mia, name: 'Mia Lou' });
      await refresh();
      expect(subtitle(root)[1]).toBe('Mia Lou');
      expect(chosen(root, 'For')).toBe('Mia Lou · single');
    });

    it('selects the user after the person was deleted, and keeps the focus', async () => {
      vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(true);
      const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
      const { root, refresh } = await edit();
      click(sheet(), 'Delete person');
      await answerCsrf();
      http()
        .expectOne({ method: 'DELETE', url: `/api/persons/${mia.id}` })
        .flush(null, { status: 204, statusText: 'No Content' });
      await refresh();
      expect(chosen(root, 'For')).toBe('Alex · single');
      expect(url()).toBe('/exemption?year=2026');
      expect(toast).toHaveBeenCalledWith('“Mia” deleted', { tone: 'success' });
      expect(await menu(root, refresh)).toEqual(['Add order', 'Assessment', 'View']);
      await vi.waitFor(() => expect(document.activeElement).not.toBe(document.body));
    });
  });

  describe('“Assessment”', () => {
    const sheets = () => [...document.body.querySelectorAll<HTMLElement>('.pn-sheet')];
    const sheet = () => sheets().at(-1) as HTMLElement;
    afterEach(() => sheets().forEach((e) => e.remove()));
    const year = withOrders(yearInfo(2026), [orderInfo()]);
    const moved = { ...year, holder: yearInfo(2026, [alex, sam]).holder };

    async function assess() {
      const page = await open([alex, sam], [summaryOf(year)]);
      http().expectOne(yearUrl(year.id)).flush(year);
      await page.refresh();
      page.root.querySelector<HTMLElement>('button[aria-label="More actions"]')?.click();
      await page.refresh();
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
        .find((item) => textOf(item) === 'Assessment')
        ?.click();
      await page.refresh();
      http().match(ALLOWANCES_URL)[0]?.flush(ALLOWANCES);
      [...sheet().querySelectorAll('input')].at(-1)?.click();
      await page.refresh();
      return page;
    }

    it('shows the couple the year moved to, also in the address, and keeps the focus', async () => {
      const { root, refresh } = await assess();
      choose(sheet(), 'Partner', 'Sam');
      await refresh();
      click(sheet(), 'Save');
      await answerCsrf();
      http()
        .expectOne({ method: 'PATCH', url: yearUrl(year.id) })
        .flush(moved);
      await refresh();
      expect(url()).toBe(`/exemption?year=2026&holder=${moved.holder.id}`);
      expect(chosen(root, 'For')).toBe('Alex & Sam · joint');
      expect(subtitle(root)).toEqual(['Saver’s allowance 2026 · Joint assessment', 'Alex & Sam']);
      await vi.waitFor(() => expect(document.activeElement).not.toBe(document.body));
    });

    it('adds a person in a sheet of its own and chooses them', async () => {
      const { root, refresh } = await assess();
      choose(sheet(), 'Partner', 'Add person …');
      await refresh();
      expect(sheets()).toHaveLength(2);
      typeInto(sheet(), 'name', 'Mia');
      click(sheet(), 'Add person');
      await answerCsrf();
      http().expectOne({ method: 'POST', url: PERSONS_URL }).flush(mia);
      await vi.waitFor(async () => {
        await refresh();
        expect(sheets()).toHaveLength(1);
      });
      expect(chosen(sheet(), 'Partner')).toBe('Mia');
      // The page behind it still shows the same person.
      expect(chosen(root, 'For')).toBe('Alex · single');
    });
  });

  describe('“Show in households”', () => {
    const items = async (root: HTMLElement, refresh: () => Promise<void>) => {
      root.querySelector<HTMLElement>('button[aria-label="More actions"]')?.click();
      await refresh();
      return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    };

    it('opens B33 for the holder and keeps the focus afterwards', async () => {
      const { root, refresh } = await open([alex, sam], [yearInfo(2026, [alex, sam])]);
      (await items(root, refresh)).find((item) => textOf(item) === 'Show in households')?.click();
      await refresh();
      const sheet = document.body.querySelector<HTMLElement>('.pn-sheet');
      expect(textOf(sheet)).toContain('Tax exemption of Alex & Sam');
      http().expectOne('/api/exemption-holders/holder-alex-sam/shares').flush([]);
      http().expectOne('/api/households').flush([privateSummary()]);
      await refresh();
      sheet?.querySelector<HTMLButtonElement>('button[aria-label="Close"]')?.click();
      await vi.waitFor(() => expect(document.activeElement).not.toBe(document.body));
      document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
    });

    it('is missing for a person without a year, who has nothing to show', async () => {
      const { root, refresh } = await open([alex], []);
      expect((await items(root, refresh)).map(textOf)).toEqual(['Add order', 'Assessment', 'View']);
    });
  });

  describe('the year', () => {
    it('is up to three segments', async () => {
      const { root, refresh } = await open([alex], [yearInfo(2024), yearInfo(2025)]);
      expect(segments(root).map(textOf)).toEqual(['2024', '2025', '2026']);
      segments(root)[1]?.click();
      await refresh();
      expect(url()).toBe(`/exemption?year=2025&holder=holder-alex`);
      expect(subtitle(root)[0]).toContain('2025');
    });

    it('is a select from four years on', async () => {
      now = AUTUMN;
      const { root, refresh } = await open([alex], [yearInfo(2024), yearInfo(2025)]);
      expect(segments(root)).toEqual([]);
      expect(options(root, 'Year')).toEqual(['2024', '2025', '2026', '2027']);
      expect(chosen(root, 'Year')).toBe('2026');
      choose(root, 'Year', '2027');
      await refresh();
      expect(subtitle(root)[0]).toContain('2027');
    });

    it('has no picker when there is only one', async () => {
      const { root } = await open([alex], []);
      expect(segments(root)).toEqual([]);
      expect(select(root, 'Year')).toBeUndefined();
    });
  });

  describe('a year with orders', () => {
    const own = withOrders(yearInfo(2026), [orderInfo({ usedCents: 1_000 })]);
    const mias = withOrders(yearInfo(2026, [mia]), [orderInfo({ amountCents: 20_000 })]);
    const persons = [alex, mia];
    const years = [summaryOf(own), summaryOf(mias)];
    const distributed = (root: HTMLElement) => textOf(root.querySelector('ft-exemption-year'));

    it('is read with its orders and shown', async () => {
      const { root, refresh } = await open(persons, years);
      expect(root.querySelector('[aria-busy="true"]')).not.toBeNull();
      http().expectOne(yearUrl(own.id)).flush(own);
      await refresh();
      expect(distributed(root)).toContain('€500.00 of €1,000.00 distributed');
      expect(root.querySelector('[aria-busy="true"]')).toBeNull();
    });

    it('never shows the answer for the holder chosen before', async () => {
      const { root, refresh } = await open(persons, years);
      const first = http().expectOne(yearUrl(own.id));
      choose(root, 'For', 'Mia · single');
      await refresh();
      const second = http().expectOne(yearUrl(mias.id));
      first.flush(own);
      await refresh();
      expect(root.querySelector('ft-exemption-year')).toBeNull();
      second.flush(mias);
      await refresh();
      expect(distributed(root)).toContain('€200.00 of €1,000.00 distributed');
    });

    it('is shown at once when it is chosen again, and read again', async () => {
      const { root, refresh } = await open(persons, years);
      http().expectOne(yearUrl(own.id)).flush(own);
      await refresh();
      choose(root, 'For', 'Mia · single');
      await refresh();
      http().expectOne(yearUrl(mias.id)).flush(mias);
      await refresh();
      choose(root, 'For', 'Alex · single');
      await refresh();
      expect(distributed(root)).toContain('€500.00');
      http().expectOne(yearUrl(own.id)).flush(own);
    });

    it('keeps the pickers when it cannot be read, and tries again without losing the focus', async () => {
      const { root, refresh } = await open(persons, years);
      failWith(yearUrl(own.id), 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(select(root, 'For')).toBeDefined();
      button(root, 'Retry')?.focus();
      click(root, 'Retry');
      await refresh();
      http().expectOne(PERSONS_URL).flush(persons);
      http().expectOne(YEARS_URL).flush(years);
      http().expectOne(yearUrl(own.id)).flush(own);
      await refresh();
      expect(distributed(root)).toContain('€500.00');
      expect(document.activeElement).not.toBe(document.body);
    });

    it('says once that it could not be read again, and keeps what was read before', async () => {
      const { root, refresh } = await open(persons, years);
      http().expectOne(yearUrl(own.id)).flush(own);
      await refresh();
      choose(root, 'For', 'Mia · single');
      await refresh();
      http().expectOne(yearUrl(mias.id)).flush(mias);
      choose(root, 'For', 'Alex · single');
      await refresh();
      failWith(yearUrl(own.id), 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(root.querySelectorAll('ft-load-problem')).toHaveLength(1);
      expect(distributed(root)).toContain('€500.00');
    });

    it('reads the years again when it was deleted meanwhile (404)', async () => {
      const { root, refresh } = await open(persons, years);
      failWith(yearUrl(own.id), 404, ErrorCode.NOT_FOUND);
      await answerRefresh(me({}, 'en'), [privateSummary()]);
      answer(persons, [summaryOf(mias)]);
      await refresh();
      expect(root.querySelector('ft-load-problem')).toBeNull();
      expect(root.querySelector('ft-exemption-year')).toBeNull();
      expect(subtitle(root)[1]).toBe('Alex');
    });
  });

  describe('a year without orders', () => {
    const empty = (root: HTMLElement) => root.querySelector('pn-empty-state');
    const last = withOrders(yearInfo(2025), [
      orderInfo({ amountCents: 60_000 }),
      orderInfo({ bankName: 'Bank am Platz', amountCents: 40_000 }),
    ]);

    it('explains an exemption order, with the allowance', async () => {
      const { root, refresh } = await open([alex], []);
      http().expectOne(ALLOWANCES_URL).flush(ALLOWANCES);
      await refresh();
      expect(textOf(empty(root))).toContain('No tax exemption orders yet');
      expect(textOf(empty(root))).toContain('€1,000.00');
    });

    it('names the allowance of a couple in the year shown', async () => {
      const { root, refresh } = await open([alex, sam], [yearInfo(2022, [alex, sam])], {
        query: '?year=2022',
      });
      http().expectOne(ALLOWANCES_URL).flush(ALLOWANCES);
      await refresh();
      expect(textOf(empty(root))).toContain('€1,602.00');
    });

    it('is explained without the amount when the allowances cannot be read', async () => {
      const { root, refresh } = await open([alex], []);
      failWith(ALLOWANCES_URL, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(textOf(empty(root))).toContain('No tax exemption orders yet');
      expect(textOf(empty(root))).not.toContain('€');
      expect(root.querySelector('ft-load-problem')).toBeNull();
    });

    it('lists the orders of the year before, which stay valid', async () => {
      const { root, refresh } = await open([alex], [summaryOf(last)]);
      http().expectOne(yearUrl(last.id)).flush(last);
      http().match(ALLOWANCES_URL);
      await refresh();
      expect(textOf(empty(root))).toContain('No orders for 2026 yet');
      expect(textOf(empty(root))).toContain('stay valid at the banks until you change them');
      expect(textOf(root.querySelector('h2'))).toBe('Orders from 2025');
      expect(
        [...root.querySelectorAll('pn-list-row')].map((row) => [
          textOf(row.querySelector('.pn-row-title')),
          textOf(row.querySelector('.pn-row-value')),
        ]),
      ).toEqual([
        ['ING', '€600.00'],
        ['Bank am Platz', '€400.00'],
      ]);
      expect(root.querySelector('.ft-page')?.querySelector('pn-list-row button')).toBeNull();
      expect(button(root, 'Add order')).toBeDefined();
    });

    it('does not list those of an older year', async () => {
      const older = withOrders(yearInfo(2024), [orderInfo()]);
      const { root, refresh } = await open([alex], [summaryOf(older)]);
      http().match(ALLOWANCES_URL);
      await refresh();
      expect(textOf(empty(root))).toContain('No orders for 2026 yet');
      expect(textOf(empty(root))).not.toContain('stay valid');
      expect(root.querySelector('pn-list-row')).toBeNull();
    });
  });

  describe('“Take over orders”', () => {
    const last = withOrders(yearInfo(2025), [orderInfo({ usedCents: 1_000 })]);
    const next = withOrders(yearInfo(2026), [orderInfo()]);
    const TAKE = 'Take over orders from 2025';
    const POST = { method: 'POST', url: `${yearUrl(last.id)}/rollover` };
    const banner = (root: HTMLElement) =>
      textOf(root.querySelector('ft-exemption-empty pn-banner'));

    async function take() {
      const show = vi.spyOn(TestBed.inject(PnToast), 'show');
      const page = await open([alex], [summaryOf(last)]);
      http().expectOne(yearUrl(last.id)).flush(last);
      await page.refresh();
      button(page.root, TAKE)?.focus();
      click(page.root, TAKE);
      await answerCsrf();
      return { ...page, show };
    }
    const fail = (status: number, code: ErrorCode, params = {}) =>
      http()
        .expectOne(POST)
        .flush({ ...problem(status, code), params }, { status, statusText: 'Error' });

    it('fills the year with one tap and shows it', async () => {
      const { root, refresh, show } = await take();
      http().expectOne(POST).flush(next);
      await refresh();
      http().expectOne(yearUrl(next.id)).flush(next);
      await refresh();
      expect(textOf(root.querySelector('ft-exemption-year'))).toContain('€0.00 of €500.00');
      expect(show).toHaveBeenCalledWith('Orders taken over into 2026', { tone: 'success' });
      await vi.waitFor(() => expect(document.activeElement).not.toBe(document.body));
    });

    it('is sent once for a double tap', async () => {
      const { root, refresh } = await take();
      await refresh();
      expect(button(root, TAKE)?.disabled).toBe(true);
      button(root, TAKE)?.click();
      await settle();
      http().expectOne(POST);
    });

    it.each([
      ['a lost answer', 0, 'Orders taken over into 2026', 'success'],
      ['orders made elsewhere', 409, '2026 already has orders. Here they are.', 'warning'],
    ])('shows the year that is filled after %s', async (_, status, text, tone) => {
      const { root, refresh, show } = await take();
      if (status === 0) http().expectOne(POST).error(new ProgressEvent('error'));
      else fail(status, ErrorCode.EXEMPTION_YEAR_HAS_ORDERS);
      await settle();
      answer([alex], [summaryOf(last), summaryOf(next)]);
      await refresh();
      http().expectOne(yearUrl(next.id)).flush(next);
      await refresh();
      expect(root.querySelector('ft-exemption-year')).not.toBeNull();
      expect(show).toHaveBeenCalledWith(text, { tone });
    });

    it('says what to do when the orders do not fit, and keeps the focus', async () => {
      const { root, refresh } = await take();
      fail(422, ErrorCode.EXEMPTION_ALLOWANCE_EXCEEDED, {
        allowanceCents: 100_000,
        distributedCents: 120_000,
      });
      await settle();
      answer([alex], [summaryOf(last)]);
      await refresh();
      expect(banner(root)).toContain('€1,200.00');
      expect(banner(root)).toContain('Add them one by one with lower amounts.');
      await vi.waitFor(() => expect(textOf(document.activeElement)).toBe(TAKE));
    });

    it('can be tried again when nothing was stored', async () => {
      const { root, refresh } = await take();
      http().expectOne(POST).error(new ProgressEvent('error'));
      await settle();
      answer([alex], [summaryOf(last)]);
      await refresh();
      expect(banner(root)).toContain('No connection');
      click(root, TAKE);
      await settle();
      http().expectOne(POST);
      await refresh();
      expect(banner(root)).toBe('');
    });

    it('says so when the orders are gone', async () => {
      const { root, refresh, show } = await take();
      failWith(POST, 404, ErrorCode.NOT_FOUND);
      await settle();
      http().expectOne('/api/auth/me').flush(me({}, 'en'));
      answer([alex], []);
      await settle();
      http().expectOne('/api/households').flush([privateSummary()]);
      await refresh();
      expect(button(root, TAKE)).toBeUndefined();
      expect(show).toHaveBeenCalledWith('There are no orders from 2025 any more.', {
        tone: 'warning',
      });
    });
  });

  describe('the orders', () => {
    const sheet = () => document.body.querySelector<HTMLElement>('.pn-sheet') as HTMLElement;
    const BANKS_URL = `/api/households/${PRIVATE_ID}/exemption-banks`;
    const year = withOrders(yearInfo(2026), [orderInfo()]);
    afterEach(() => document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove()));

    it('adds the first one from the empty page, which then shows it and keeps the focus', async () => {
      const { root, refresh } = await open([alex], []);
      button(root, 'Add order')?.focus();
      click(root, 'Add order');
      await refresh();
      http().expectOne(BANKS_URL).flush({ bankKeys: [] });
      choose(sheet(), 'Bank', 'ING');
      typeInto(sheet(), 'amount', '500');
      await refresh();
      click(sheet(), 'Add order');
      await answerCsrf();
      http()
        .expectOne({ method: 'POST', url: YEARS_URL })
        .flush(withOrders(yearInfo(2026), []));
      await settle();
      http()
        .expectOne({ method: 'POST', url: `${yearUrl(year.id)}/orders` })
        .flush(year.orders[0] ?? null);
      await settle();
      http().expectOne(yearUrl(year.id)).flush(year);
      await refresh();
      // The page reads what it shows now.
      http().match(yearUrl(year.id))[0]?.flush(year);
      await refresh();
      expect(textOf(root.querySelector('ft-exemption-year'))).toContain('€0.00 of €500.00');
      await vi.waitFor(() => expect(document.activeElement).not.toBe(document.body));
    });

    it('opens the page of one', async () => {
      const { root, refresh } = await open([alex], [summaryOf(year)]);
      http().expectOne(yearUrl(year.id)).flush(year);
      await refresh();
      root.querySelector<HTMLElement>('ft-exemption-year pn-list-row button')?.click();
      await refresh();
      expect(url()).toBe('/exemption/orders/order-ing');
      // S10 reads the order and everything again.
      http().match(() => true);
    });

    describe('and their usages', () => {
      const used = withOrders(yearInfo(2026), [orderInfo({ usedCents: 1_000 })]);
      const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
      async function show(detail = used, query = '') {
        const page = await open([alex], [summaryOf(detail)], { query });
        http().expectOne(yearUrl(detail.id)).flush(detail);
        await page.refresh();
        return page;
      }
      const openMenu = async (root: HTMLElement, refresh: () => Promise<void>) => {
        root.querySelector<HTMLButtonElement>('button[aria-label="More actions"]')?.click();
        await refresh();
      };

      it('“Show all” leads to those of the year and the holder', async () => {
        const { root, refresh } = await show();
        root.querySelector<HTMLElement>('button[aria-label="Show all usages"]')?.click();
        await refresh();
        expect(url()).toBe('/exemption/usage?year=2026&holder=holder-alex');
        // S12 reads everything again.
        http().match(() => true);
      });

      it('has no “Show all” without a usage', async () => {
        const { root } = await show(year);
        expect(root.querySelector('button[aria-label^="Show all"]')).toBeNull();
      });

      it('“Add usage” opens B13, and the sums follow', async () => {
        const { root, refresh } = await show();
        await openMenu(root, refresh);
        items()
          .find((item) => textOf(item) === 'Add usage')
          ?.click();
        await refresh();
        http().expectOne(yearUrl(used.id)).flush(used);
        await refresh();
        expect(textOf(sheet().querySelector('select'))).toContain('ING');
        typeInto(sheet(), 'amount', '20');
        await refresh();
        click(sheet(), 'Add usage');
        await answerCsrf();
        http()
          .expectOne({ method: 'POST', url: '/api/exemption-orders/order-ing/usages' })
          .flush(usageInfo());
        await settle();
        http()
          .expectOne(yearUrl(used.id))
          .flush(withOrders(yearInfo(2026), [orderInfo({ usedCents: 3_000 })]));
        await refresh();
        expect(textOf(root.querySelector('ft-exemption-year'))).toContain('€30.00 of €500.00');
      });

      it('“Add order” is in “…” of a year with orders, and opens B12', async () => {
        const { root, refresh } = await show();
        await openMenu(root, refresh);
        expect(items().map(textOf)).toEqual([
          'Add order',
          'Add usage',
          'Assessment',
          'Show in households',
          'View',
        ]);
        items()[0]?.click();
        await refresh();
        http().expectOne(BANKS_URL).flush({ bankKeys: [] });
        http().expectOne(yearUrl(used.id)).flush(used);
        await refresh();
        expect(textOf(sheet().querySelector('h2'))).toBe('Add order');
      });

      it('“Add order” is off in “…” while offline', async () => {
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        const { root, refresh } = await show();
        await openMenu(root, refresh);
        const off = items().filter((item) => item.matches(':disabled, [aria-disabled="true"]'));
        expect(off.map(textOf)).toEqual(['Add order', 'Add usage']);
      });

      it('has no “Add usage” without an order', async () => {
        const empty = await open([alex], []);
        await openMenu(empty.root, empty.refresh);
        expect(items().map(textOf)).toEqual(['Add order', 'Assessment', 'View']);
      });

      it('has no “Add usage” before the year has started', async () => {
        now = AUTUMN;
        const next = withOrders(yearInfo(2027), [orderInfo()]);
        const { root, refresh } = await show(next, '?year=2027');
        await openMenu(root, refresh);
        expect(items().map(textOf)).toEqual([
          'Add order',
          'Assessment',
          'Show in households',
          'View',
        ]);
      });
    });

    it('cannot be added offline', async () => {
      const { root, refresh } = await open([alex], []);
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
      await refresh();
      expect(button(root, 'Add order')?.disabled).toBe(true);
    });
  });

  it('follows a year that has more or fewer orders than the list says', async () => {
    const year = withOrders(yearInfo(2026), [orderInfo()]);
    const { root, refresh } = await open([alex], [summaryOf(year)]);
    http()
      .expectOne(yearUrl(year.id))
      .flush(withOrders(yearInfo(2026), []));
    await refresh();
    expect(textOf(root.querySelector('pn-empty-state'))).toContain('No tax exemption orders yet');
  });

  describe('the address', () => {
    const years = [yearInfo(2025), yearInfo(2025, [mia]), yearInfo(2026, [mia])];

    it('opens the holder and the year it names, also after a reload', async () => {
      const { root } = await open([alex, mia], years, { query: '?year=2025&holder=holder-mia' });
      expect(subtitle(root)).toEqual(['Saver’s allowance 2025 · Single assessment', 'Mia']);
    });

    it.each([
      '?year=1999&holder=somebody',
      '?year=20x6&holder=',
      '?year=2025&year=2026&holder=%00',
    ])('falls back to the user and a year they have for %s', async (query) => {
      const { root } = await open([alex, mia], years, { query });
      expect(subtitle(root)[1]).toBe('Alex');
      expect(root.querySelector('ft-load-problem')).toBeNull();
    });

    it('has the choice again after Back', async () => {
      const { root, refresh } = await open([alex, mia], years);
      choose(root, 'For', 'Mia · single');
      await refresh();
      await TestBed.inject(Router).navigateByUrl('/more');
      TestBed.inject(Location).back();
      await settle();
      await vi.waitFor(() => expect(url()).toContain('holder-mia'));
      await refresh();
      http().match(PERSONS_URL)[0]?.flush([alex, mia]);
      http().match(YEARS_URL)[0]?.flush(years);
      await refresh();
      expect(subtitle(root)[1]).toBe('Mia');
    });
  });

  describe('without data', () => {
    it('shows the error with “Retry” when the page cannot be loaded', async () => {
      const { root, refresh } = await openSignedIn('/exemption');
      http().expectOne(PERSONS_URL).flush([alex]);
      failWith(YEARS_URL, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(root.querySelector('pn-select')).toBeNull();
      click(root, 'Retry');
      answer([alex], []);
      await refresh();
      expect(subtitle(root)[1]).toBe('Alex');
    });

    it('does not exist in a shared household that has it switched off, and nothing is asked', async () => {
      const user = withHouseholds(me({}, 'en'), [sharedSummary()], SHARED_ID, {
        shareExemption: false,
      });
      const { root, refresh } = await openSignedIn('/exemption', null, user);
      await refresh();
      expect(textOf(root.querySelector('ft-load-problem'))).toContain('Not found');
      expect(subtitle(root)).toEqual([]);
    });
  });

  it('says that it is offline and still shows what was read', async () => {
    const { root, refresh } = await open([alex, mia], []);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await refresh();
    expect(textOf(root.querySelector('pn-banner'))).toContain('You are offline');
    choose(root, 'For', 'Mia · single');
    await refresh();
    expect(subtitle(root)[1]).toBe('Mia');
  });

  it('shows nothing of the private household after a switch, also from a late answer', async () => {
    const user = withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], PRIVATE_ID);
    const { root, refresh } = await openSignedIn('/exemption', null, user);
    const persons = http().expectOne(PERSONS_URL);
    const years = http().expectOne(YEARS_URL);
    TestBed.inject(SessionService).updatePreferences({
      ...user.preferences,
      activeHouseholdId: SHARED_ID,
    });
    persons.flush([alex, sam]);
    years.flush([yearInfo(2026, [alex, sam])]);
    await refresh();
    expect(textOf(root)).not.toContain('Sam');
    expect(textOf(root.querySelector('ft-load-problem'))).toContain('Not found');
  });
});
