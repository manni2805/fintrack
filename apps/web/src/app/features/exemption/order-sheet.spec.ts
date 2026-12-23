import { TestBed } from '@angular/core/testing';
import {
  ErrorCode,
  type ExemptionOrderCreateRequest,
  type ExemptionOrderInfo,
  type ExemptionYearInfo,
  type PersonInfo,
} from '@fintrack/shared';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnToast } from '@manni2805/pane/toast';
import {
  ALLOWANCES,
  ALLOWANCES_URL,
  NOW,
  PERSONS_URL,
  YEARS_URL,
  alex,
  orderInfo,
  sam,
  summaryOf,
  withOrders,
  yearInfo,
  yearUrl,
} from '../../../testing/exemption';
import { PRIVATE_ID, answerRefresh, openSheet } from '../../../testing/households';
import { withoutLoadingStates } from '../../../testing/loading-states';
import {
  answerCsrf,
  button,
  choose,
  click,
  failWith,
  field,
  fieldOf,
  focused,
  http,
  me,
  problem,
  provideTestApp,
  settle,
  startSession,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { SessionService } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';
import { ExemptionService } from '../../core/exemption/exemption.service';
import { OrderSheet } from './order-sheet';

const BANKS_URL = `/api/households/${PRIVATE_ID}/exemption-banks`;
const YEAR = yearInfo(2026);
const ing = orderInfo({ amountCents: 50_000 });
const CREATED = { status: 201, statusText: 'Created' };

describe('B12 order sheet', () => {
  withoutLoadingStates();
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [...provideTestApp(), { provide: CLOCK, useValue: () => NOW }],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  const bank = (sheet: HTMLElement) =>
    sheet.querySelector<HTMLSelectElement>('select[name="bank"]') as HTMLSelectElement;
  const bankField = (sheet: HTMLElement) => textOf(sheet.querySelector('pn-select'));
  const banner = (sheet: HTMLElement) => textOf(sheet.querySelector('pn-banner'));
  const toast = () => vi.spyOn(TestBed.inject(PnToast), 'show');
  const answerLists = (years: ExemptionYearInfo[]) => {
    http().expectOne(PERSONS_URL).flush([alex, sam]);
    http().expectOne(YEARS_URL).flush(years);
  };

  /** Opens the sheet for 2026; without `orders` there is no year yet. */
  async function open({
    orders,
    persons = [alex],
    order,
    banks = ['dkb', 'ing'],
  }: {
    orders?: ExemptionOrderInfo[];
    persons?: PersonInfo[];
    order?: ExemptionOrderInfo;
    banks?: string[] | null;
  } = {}) {
    const year = orders && withOrders(YEAR, orders);
    await startSession({}, me({}, 'en'));
    void TestBed.inject(ExemptionService).load();
    answerLists(year ? [summaryOf(year)] : []);
    await settle();
    const data = { householdId: PRIVATE_ID, persons, taxYear: 2026, order };
    const opened = await openSheet<string>(OrderSheet, data);
    http().expectOne(ALLOWANCES_URL).flush(ALLOWANCES);
    if (banks) http().expectOne(BANKS_URL).flush({ bankKeys: banks });
    else failWith(BANKS_URL, 500, ErrorCode.INTERNAL_ERROR);
    if (year) http().expectOne(yearUrl(year.id)).flush(year);
    await opened.refresh();
    return opened;
  }

  describe('editing an order', () => {
    const dkb = orderInfo({ bankKey: 'dkb', amountCents: 40_000 });
    const PATCH = { method: 'PATCH', url: `/api/exemption-orders/${ing.id}` };
    const DELETE = { method: 'DELETE', url: PATCH.url };
    const reasonOf = (sheet: HTMLElement, control: HTMLElement | undefined) =>
      textOf(sheet.querySelector(`#${control?.getAttribute('aria-describedby') ?? 'none'}`));

    const edit = (overrides: Partial<ExemptionOrderInfo> = {}) => {
      const order = { ...ing, ...overrides };
      return open({ orders: [order, dkb], order });
    };
    async function save(
      { sheet, refresh }: { sheet: HTMLElement; refresh: () => Promise<void> },
      amount: string,
    ) {
      typeInto(sheet, 'amount', amount);
      await refresh();
      click(sheet, 'Save changes');
      await answerCsrf();
    }
    /** What is read again after a refusal: the lists, then the year. */
    const answerAll = async (orders: ExemptionOrderInfo[]) => {
      const year = withOrders(YEAR, orders);
      answerLists([summaryOf(year)]);
      await settle();
      http().expectOne(yearUrl(YEAR.id)).flush(year);
    };

    it('starts with the order and does not count it as distributed', async () => {
      const { sheet } = await edit();
      expect(textOf(bank(sheet).selectedOptions[0])).toBe('ING');
      const disabled = [...bank(sheet).options].filter((one) => one.disabled && one.value);
      expect(disabled.map(textOf)).toEqual(['DKB']);
      expect(textOf(fieldOf(sheet, 'amount'))).toContain(
        'Already distributed to other banks: €400.00. Still free: €600.00.',
      );
      expect(button(sheet, 'Save changes')?.disabled).toBe(true);
    });

    it('sends only what has changed', async () => {
      const show = toast();
      const opened = await edit();
      await save(opened, '600');
      const request = http().expectOne(PATCH);
      expect(request.request.body).toEqual({ amountCents: 60_000 });
      const changed = { ...ing, amountCents: 60_000 };
      request.flush(changed);
      await settle();
      http()
        .expectOne(yearUrl(YEAR.id))
        .flush(withOrders(YEAR, [changed, dkb]));
      await opened.refresh();
      await expect(opened.ref.closed).resolves.toBe('saved');
      expect(show).toHaveBeenCalledWith('Order saved', { tone: 'success' });
    });

    it('sends both fields of another bank', async () => {
      const { sheet, refresh } = await edit();
      choose(sheet, 'Bank', 'Other bank');
      await refresh();
      typeInto(sheet, 'bankName', 'Bank am Platz');
      await refresh();
      click(sheet, 'Save changes');
      await answerCsrf();
      expect(http().expectOne(PATCH).request.body).toEqual({
        bankKey: null,
        bankName: 'Bank am Platz',
      });
    });

    it('can send the old amount after a lost answer', async () => {
      const opened = await edit();
      await save(opened, '600');
      http().expectOne(PATCH).error(new ProgressEvent('error'));
      await opened.refresh();
      typeInto(opened.sheet, 'amount', '500');
      await opened.refresh();
      click(opened.sheet, 'Save changes');
      await settle();
      expect(http().expectOne(PATCH).request.body).toEqual({ amountCents: 50_000 });
    });

    it('cannot go below what is used, and says how much that is', async () => {
      const { sheet, refresh } = await edit({ usedCents: 30_000 });
      typeInto(sheet, 'amount', '299.99');
      await refresh();
      click(sheet, 'Save changes');
      await refresh();
      expect(textOf(fieldOf(sheet, 'amount'))).toContain('below its usage of €300.00');
      expect(focused()).toBe('amount');
    });

    it('says so too when only the API knows of the usage', async () => {
      const opened = await edit();
      await save(opened, '100');
      http()
        .expectOne(PATCH)
        .flush(
          {
            ...problem(422, ErrorCode.EXEMPTION_ORDER_BELOW_USAGE),
            params: { usedCents: 30_000 },
          },
          { status: 422, statusText: 'Unprocessable' },
        );
      await opened.refresh();
      expect(textOf(fieldOf(opened.sheet, 'amount'))).toContain('below its usage of €300.00');
      await answerAll([{ ...ing, usedCents: 30_000 }, dkb]);
    });

    it('closes when the order is gone', async () => {
      const show = toast();
      const opened = await edit();
      await save(opened, '600');
      failWith(PATCH, 404, ErrorCode.NOT_FOUND);
      await answerRefresh(me({}, 'en'));
      await answerAll([dkb]);
      await expect(opened.ref.closed).resolves.toBeUndefined();
      expect(show).toHaveBeenCalledWith('This order no longer exists.', { tone: 'warning' });
    });

    describe('“Delete order”', () => {
      const confirm = (answer = true) =>
        vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(answer);

      it('asks, then deletes', async () => {
        const asked = confirm();
        const show = toast();
        const { sheet, ref, refresh } = await edit();
        click(sheet, 'Delete order');
        await answerCsrf();
        expect(asked).toHaveBeenCalledWith(
          expect.objectContaining({ title: 'Delete the order at ING?', kind: 'destructive' }),
        );
        http().expectOne(DELETE).flush(null, { status: 204, statusText: 'No Content' });
        await settle();
        http()
          .expectOne(yearUrl(YEAR.id))
          .flush(withOrders(YEAR, [dkb]));
        await refresh();
        await expect(ref.closed).resolves.toBe('deleted');
        expect(show).toHaveBeenCalledWith('Order deleted', { tone: 'success' });
      });

      it('deletes nothing on Cancel', async () => {
        confirm(false);
        const { sheet, refresh } = await edit();
        click(sheet, 'Delete order');
        await refresh();
        http().expectNone(DELETE);
      });

      it('is disabled with usages, and says why', async () => {
        const { sheet } = await edit({ usedCents: 1 });
        const remove = button(sheet, 'Delete order');
        expect(remove?.disabled).toBe(true);
        expect(reasonOf(sheet, remove)).toBe('This order has usages and can’t be deleted.');
      });

      it('says so and keeps the focus when it got a usage meanwhile', async () => {
        confirm();
        const { sheet, refresh } = await edit();
        button(sheet, 'Delete order')?.focus();
        click(sheet, 'Delete order');
        await answerCsrf();
        failWith(DELETE, 409, ErrorCode.EXEMPTION_ORDER_HAS_USAGES);
        await settle();
        await answerAll([{ ...ing, usedCents: 1 }, dkb]);
        await refresh();
        expect(banner(sheet)).toContain('This order has usages.');
        expect(button(sheet, 'Delete order')?.disabled).toBe(true);
        expect(focused()).toBe('amount');
      });
    });
  });

  describe('adding an order', () => {
    const POST_YEAR = { method: 'POST', url: YEARS_URL };
    const POST = { method: 'POST', url: `${yearUrl(YEAR.id)}/orders` };
    const dkb = orderInfo({ bankKey: 'dkb', amountCents: 20_000 });

    async function send(
      { sheet, refresh }: { sheet: HTMLElement; refresh: () => Promise<void> },
      name = 'DKB',
      amount = '200',
    ) {
      choose(sheet, 'Bank', name);
      typeInto(sheet, 'amount', amount);
      await refresh();
      click(sheet, 'Add order');
      await answerCsrf();
    }
    const sent = () => {
      const request = http().expectOne(POST);
      return { request, body: request.request.body as ExemptionOrderCreateRequest };
    };
    const answerYear = async (orders: ExemptionOrderInfo[]) => {
      await settle();
      http().expectOne(yearUrl(YEAR.id)).flush(withOrders(YEAR, orders));
    };

    it('says for whom, which year and how much it can be', async () => {
      const single = await open();
      expect(textOf(single.sheet)).toContain('Tax exemption 2026 · Alex · allowance €1,000.00');
      expect(textOf(fieldOf(single.sheet, 'amount'))).toContain(
        'Already distributed to other banks: €0.00. Still free: €1,000.00.',
      );
    });

    it('knows the allowance of a couple without a year', async () => {
      const { sheet } = await open({ persons: [alex, sam] });
      expect(textOf(sheet)).toContain('Alex & Sam · allowance €2,000.00');
    });

    it('offers the own banks first, then all others, then another one', async () => {
      const { sheet } = await open({ orders: [ing] });
      const options = [...bank(sheet).options];
      const names = options.map((option) => textOf(option));
      expect(names.slice(0, 4)).toEqual(['Choose bank', 'DKB', 'ING', 'Sparkasse']);
      expect(names.at(-1)).toBe('Other bank');
      expect(new Set(names).size).toBe(names.length);
      const disabled = options.filter((option) => option.disabled && option.value).map(textOf);
      expect(disabled).toEqual(['ING']);
      expect(bankField(sheet)).toContain('Banks with an order in 2026 can’t be chosen.');
    });

    it('offers the catalogue when the own banks cannot be read', async () => {
      const { sheet } = await open({ banks: null });
      expect(textOf(bank(sheet).options[1])).toBe('Sparkasse');
      expect(banner(sheet)).toBe('');
    });

    it('needs a bank and an amount', async () => {
      const { sheet, refresh } = await open();
      click(sheet, 'Add order');
      await refresh();
      expect(bankField(sheet)).toContain('Fill in this field.');
      expect(focused()).toBe('bank');
      choose(sheet, 'Bank', 'Other bank');
      await refresh();
      click(sheet, 'Add order');
      await refresh();
      expect(focused()).toBe('bankName');
      typeInto(sheet, 'bankName', ' Bank am Platz ');
      click(sheet, 'Add order');
      await refresh();
      expect(focused()).toBe('amount');
    });

    it('starts the year with the first order', async () => {
      const show = toast();
      const opened = await open();
      choose(opened.sheet, 'Bank', 'Other bank');
      await opened.refresh();
      typeInto(opened.sheet, 'bankName', ' Bank am Platz ');
      typeInto(opened.sheet, 'amount', '200');
      click(opened.sheet, 'Add order');
      await answerCsrf();
      const year = http().expectOne(POST_YEAR);
      expect(year.request.body).toMatchObject({ taxYear: 2026, personIds: [alex.id] });
      year.flush(withOrders(YEAR, []), CREATED);
      await settle();
      const { request, body } = sent();
      expect(body).toMatchObject({
        bankKey: null,
        bankName: 'Bank am Platz',
        amountCents: 20_000,
      });
      request.flush(orderInfo({ bankName: 'Bank am Platz' }), CREATED);
      await answerYear([orderInfo({ bankName: 'Bank am Platz' })]);
      await opened.refresh();
      await expect(opened.ref.closed).resolves.toBe('saved');
      expect(show).toHaveBeenCalledWith('Order added', { tone: 'success' });
    });

    it('starts no second year when only the order failed', async () => {
      const opened = await open();
      await send(opened);
      http().expectOne(POST_YEAR).flush(withOrders(YEAR, []), CREATED);
      await settle();
      const first = sent();
      first.request.error(new ProgressEvent('error'));
      await opened.refresh();
      expect(banner(opened.sheet)).toContain('Not saved');
      expect(focused()).not.toBe('nothing');
      click(opened.sheet, 'Add order');
      await settle();
      expect(sent().body).toEqual(first.body);
    });

    it('sends the same year again when its answer got lost', async () => {
      const opened = await open();
      await send(opened);
      const first = http().expectOne(POST_YEAR);
      first.error(new ProgressEvent('error'));
      await opened.refresh();
      click(opened.sheet, 'Add order');
      await settle();
      expect(http().expectOne(POST_YEAR).request.body).toEqual(first.request.body);
    });

    it('uses the year that was started elsewhere meanwhile', async () => {
      const opened = await open();
      await send(opened);
      failWith(POST_YEAR, 409, ErrorCode.EXEMPTION_YEAR_EXISTS);
      await settle();
      answerLists([YEAR]);
      await settle();
      sent();
    });

    it('starts the year anew when it was deleted meanwhile', async () => {
      const opened = await open({ orders: [] });
      await send(opened);
      sent().request.flush(problem(404, ErrorCode.NOT_FOUND), {
        status: 404,
        statusText: 'Not Found',
      });
      await settle();
      http().expectOne('/api/auth/me').flush(me({}, 'en'));
      answerLists([]);
      await settle();
      http().expectOne('/api/households').flush([]);
      await opened.refresh();
      expect(banner(opened.sheet)).toContain('was deleted meanwhile. Try again');
      click(opened.sheet, 'Add order');
      await settle();
      http().expectOne(POST_YEAR);
    });

    it('takes new ids when the server refuses the time in them', async () => {
      const opened = await open({ orders: [] });
      await send(opened);
      const first = sent();
      first.request.flush(
        problem(400, ErrorCode.VALIDATION_FAILED, { id: field('CLIENT_ID_OUT_OF_WINDOW') }),
        { status: 400, statusText: 'Bad Request' },
      );
      await opened.refresh();
      expect(banner(opened.sheet)).toContain('Check the date and time');
      click(opened.sheet, 'Add order');
      await settle();
      expect(sent().body.id).not.toBe(first.body.id);
    });

    it('says while typing when it is more than what is free', async () => {
      const { sheet, refresh } = await open({ orders: [ing] });
      choose(sheet, 'Bank', 'DKB');
      typeInto(sheet, 'amount', '500,01');
      await refresh();
      expect(textOf(fieldOf(sheet, 'amount'))).toContain('At most €500.00 is still free.');
      click(sheet, 'Add order');
      await refresh();
      expect(focused()).toBe('amount');
      typeInto(sheet, 'amount', '500');
      await refresh();
      expect(textOf(fieldOf(sheet, 'amount'))).toContain('Still free: €500.00.');
    });

    it('says what to do when nothing is free', async () => {
      const { sheet, refresh } = await open({ orders: [orderInfo({ amountCents: 100_000 })] });
      typeInto(sheet, 'amount', '1');
      await refresh();
      expect(textOf(fieldOf(sheet, 'amount'))).toContain('Lower or delete another order first.');
    });

    it('says what is free now when the API knows of another order', async () => {
      const opened = await open({ orders: [ing] });
      await send(opened, 'DKB', '400');
      sent().request.flush(
        {
          ...problem(422, ErrorCode.EXEMPTION_ALLOWANCE_EXCEEDED),
          params: { allowanceCents: 100_000, distributedCents: 120_000 },
        },
        { status: 422, statusText: 'Unprocessable' },
      );
      await opened.refresh();
      const amount = textOf(fieldOf(opened.sheet, 'amount'));
      expect(amount).toContain('At most €200.00 is still free.');
      expect(focused()).toBe('amount');
      const now = withOrders(YEAR, [ing, orderInfo({ bankKey: 'n26', amountCents: 30_000 })]);
      answerLists([summaryOf(now)]);
      await settle();
      http().expectOne(yearUrl(YEAR.id)).flush(now);
      await opened.refresh();
      expect(bank(opened.sheet).querySelector('[value="n26"]')?.matches(':disabled')).toBe(true);
    });

    it('says at the bank that it has an order already', async () => {
      const opened = await open({ orders: [] });
      await send(opened);
      failWith(POST, 409, ErrorCode.EXEMPTION_BANK_TAKEN);
      await opened.refresh();
      expect(bankField(opened.sheet)).toContain('already an order at this bank');
      expect(focused()).toBe('bank');
      answerLists([summaryOf(withOrders(YEAR, [dkb]))]);
      await settle();
      http()
        .expectOne(yearUrl(YEAR.id))
        .flush(withOrders(YEAR, [dkb]));
      choose(opened.sheet, 'Bank', 'N26');
      await opened.refresh();
      expect(bankField(opened.sheet)).not.toContain('already an order');
    });

    it('reads again after closing when an answer got lost', async () => {
      const opened = await open({ orders: [] });
      await send(opened);
      sent().request.error(new ProgressEvent('error'));
      await opened.refresh();
      opened.ref.close();
      await settle();
      const stored = withOrders(YEAR, [dkb]);
      answerLists([summaryOf(stored)]);
      await settle();
      http().expectOne(yearUrl(YEAR.id)).flush(stored);
    });

    it.each([true, false])('still says how it ended after closing (saved: %s)', async (saved) => {
      const show = toast();
      const opened = await open({ orders: [] });
      await send(opened);
      const { request } = sent();
      opened.ref.close();
      await settle();
      if (saved) {
        request.flush(dkb, CREATED);
        await answerYear([dkb]);
        await settle();
        expect(show).toHaveBeenCalledWith('Order added', { tone: 'success' });
      } else {
        request.error(new ProgressEvent('error'));
        await settle();
        answerLists([YEAR]);
        await answerYear([]);
        expect(show).toHaveBeenCalledWith(expect.stringContaining('You are offline'), {
          tone: 'warning',
        });
      }
    });

    it('cannot be sent offline and says why', async () => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      const { sheet } = await open();
      const submit = button(sheet, 'Add order');
      expect(submit?.disabled).toBe(true);
      const hint = sheet.querySelector(`#${submit?.getAttribute('aria-describedby') ?? 'none'}`);
      expect(textOf(hint)).toContain('You are offline');
    });

    it('closes when the session ends', async () => {
      const { ref } = await open();
      TestBed.inject(SessionService).endLocally();
      await expect(ref.closed).resolves.toBeUndefined();
    });
  });
});
