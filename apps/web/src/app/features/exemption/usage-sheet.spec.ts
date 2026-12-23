import { TestBed } from '@angular/core/testing';
import {
  ErrorCode,
  type ExemptionOrderInfo,
  type ExemptionUsageCreateRequest,
  type ExemptionUsageInfo,
} from '@fintrack/shared';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnToast, type PnToastOptions } from '@manni2805/pane/toast';
import {
  NOW,
  orderInfo,
  orderUrl,
  usageInfo,
  usageUrl,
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
import { UsageSheet, type UsageSheetData } from './usage-sheet';

const ing = orderInfo({ amountCents: 50_000, usedCents: 41_185 });
const dkb = orderInfo({ bankKey: 'dkb', amountCents: 20_000 });
const usage = usageInfo({ amountCents: 9_640, note: 'Interest Q1', accountId: 'a1' });
const POST = { method: 'POST', url: `${orderUrl(ing.id)}/usages` };
const PATCH = { method: 'PATCH', url: usageUrl(usage.id) };

describe('B13 and B14 usage sheet', () => {
  withoutLoadingStates();
  let now = NOW;
  beforeEach(() => {
    now = NOW;
    TestBed.configureTestingModule({
      providers: [...provideTestApp(), { provide: CLOCK, useValue: () => now }],
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  const toast = () => vi.spyOn(TestBed.inject(PnToast), 'show');
  const banner = (sheet: HTMLElement) => textOf(sheet.querySelector('pn-banner'));
  const amountField = (sheet: HTMLElement) => textOf(fieldOf(sheet, 'amount'));
  const dateField = (sheet: HTMLElement) =>
    sheet.querySelector<HTMLInputElement>('input[name="usageDate"]') as HTMLInputElement;

  type Opened = Awaited<ReturnType<typeof open>>;
  async function open({
    orders = [ing, dkb],
    taxYear = 2026,
    stored,
    ...data
  }: Partial<Pick<UsageSheetData, 'orderId' | 'usage'>> & {
    orders?: ExemptionOrderInfo[];
    taxYear?: number;
    /** The usage as the API has it. */
    stored?: ExemptionUsageInfo;
  } = {}) {
    const year = withOrders(yearInfo(taxYear), orders);
    await startSession({}, me({}, 'en'));
    const opened = await openSheet<string>(UsageSheet, { householdId: PRIVATE_ID, year, ...data });
    http().expectOne(yearUrl(year.id)).flush(year);
    if (data.usage) {
      http()
        .expectOne(usageUrl(data.usage.id))
        .flush(stored ?? data.usage);
    }
    await opened.refresh();
    /** The sums after a change, or after a refusal. */
    const answerYear = async (after = orders) => {
      await settle();
      http().expectOne(yearUrl(year.id)).flush(withOrders(year, after));
      await opened.refresh();
    };
    return { ...opened, answerYear };
  }
  const exceeded = (usedCents: number) =>
    [
      {
        ...problem(422, ErrorCode.EXEMPTION_ORDER_EXCEEDED),
        params: { orderCents: 50_000, usedCents },
      },
      { status: 422, statusText: 'Unprocessable' },
    ] as const;

  describe('adding a usage', () => {
    async function send({ sheet, refresh }: Opened, amount = '50') {
      typeInto(sheet, 'amount', amount);
      await refresh();
      click(sheet, 'Add usage');
      await answerCsrf();
    }
    const sent = () => {
      const request = http().expectOne(POST);
      return { request, body: request.request.body as ExemptionUsageCreateRequest };
    };

    it('says which order it is about and how much of it is used', async () => {
      const { sheet } = await open({ orderId: ing.id });
      expect(textOf(sheet)).toContain('ING · €411.85 of €500.00 used so far');
      expect(sheet.querySelector('select')).toBeNull();
      expect(amountField(sheet)).toContain(
        'Interest or dividends offset against the order. Still free: €88.15.',
      );
    });

    it('says while typing what is free afterwards', async () => {
      const { sheet, refresh } = await open({ orderId: ing.id });
      typeInto(sheet, 'amount', '88');
      await refresh();
      expect(amountField(sheet)).toContain('Still free afterwards: €0.15.');
      typeInto(sheet, 'amount', '88,16');
      await refresh();
      expect(amountField(sheet)).toContain('At most €88.15 of this order is still free.');
    });

    it('adds one with today in Germany and an empty note', async () => {
      // 16 June in Berlin, still 15 June in New York.
      now = new Date('2026-06-15T22:30:00.000Z');
      const show = toast();
      const opened = await open({ orderId: ing.id });
      expect(dateField(opened.sheet).value).toBe('2026-06-16');
      expect(dateField(opened.sheet).max).toBe('2026-06-16');
      await send(opened);
      const { request, body } = sent();
      expect(body).toEqual({
        id: expect.stringMatching(/^[0-9a-f-]{36}$/) as string,
        amountCents: 5_000,
        usageDate: '2026-06-16',
        note: null,
      });
      request.flush(usage, { status: 201, statusText: 'Created' });
      await opened.answerYear();
      await expect(opened.ref.closed).resolves.toBe('saved');
      expect(show).toHaveBeenCalledWith('Usage added', { tone: 'success' });
    });

    it('sends the note without blanks around it', async () => {
      const opened = await open({ orderId: ing.id });
      typeInto(opened.sheet, 'note', '  Interest Q2 ');
      await send(opened);
      expect(sent().body.note).toBe('Interest Q2');
    });

    it('starts a past year with its last day and offers only its days', async () => {
      const { sheet } = await open({ orderId: ing.id, taxYear: 2025 });
      const { value, min, max } = dateField(sheet);
      expect([value, min, max]).toEqual(['2025-12-31', '2025-01-01', '2025-12-31']);
    });

    it.each([
      ['', 'Choose a day in 2026.'],
      ['2025-12-31', 'Choose a day in 2026.'],
      ['2026-06-16', 'Choose a date that isn’t in the future.'],
    ])('does not send the date “%s”', async (day, words) => {
      const { sheet, refresh } = await open({ orderId: ing.id });
      typeInto(sheet, 'amount', '50');
      typeInto(sheet, 'usageDate', day);
      await refresh();
      click(sheet, 'Add usage');
      await refresh();
      expect(textOf(fieldOf(sheet, 'usageDate'))).toContain(words);
      expect(focused()).toBe('usageDate');
    });

    it('lets the user choose the order, and says what is free there', async () => {
      const opened = await open();
      const { sheet, refresh } = opened;
      expect(textOf(sheet.querySelector('pn-select'))).toContain('Order');
      choose(sheet, 'Order', 'ING');
      await refresh();
      expect(amountField(sheet)).toContain('Still free: €88.15.');
      choose(sheet, 'Order', 'DKB');
      await refresh();
      expect(amountField(sheet)).toContain('Still free: €200.00.');
      choose(sheet, 'Order', 'ING');
      await send(opened);
      http().expectOne(POST);
    });

    it('asks for the order when none is chosen', async () => {
      const { sheet, refresh } = await open();
      typeInto(sheet, 'amount', '50');
      await refresh();
      click(sheet, 'Add usage');
      await refresh();
      expect(textOf(sheet.querySelector('pn-select'))).toContain('Fill in this field.');
      expect(focused()).toBe('order');
    });

    it('has the only order chosen', async () => {
      const { sheet } = await open({ orders: [ing] });
      expect(textOf(sheet.querySelector('select')?.selectedOptions[0])).toBe('ING');
    });

    it('says how much is free when the API knows better', async () => {
      const opened = await open({ orderId: ing.id });
      await send(opened);
      http()
        .expectOne(POST)
        .flush(...exceeded(48_000));
      await opened.answerYear([{ ...ing, usedCents: 48_000 }, dkb]);
      expect(amountField(opened.sheet)).toContain('At most €20.00 of this order is still free.');
      expect(focused()).toBe('amount');
    });

    it('says what to do when nothing is free', async () => {
      const opened = await open({ orders: [{ ...ing, usedCents: 50_000 }], orderId: ing.id });
      typeInto(opened.sheet, 'amount', '1');
      await opened.refresh();
      expect(amountField(opened.sheet)).toContain(
        'This order is used up. Raise it first if the bank has a higher one.',
      );
    });

    it('shows the errors of the API at their fields', async () => {
      const opened = await open({ orderId: ing.id });
      await send(opened);
      http()
        .expectOne(POST)
        .flush(
          {
            ...problem(400, ErrorCode.VALIDATION_FAILED),
            errors: { usageDate: field('DATE_IN_FUTURE'), note: field('MAX_LENGTH') },
          },
          { status: 400, statusText: 'Bad Request' },
        );
      await opened.refresh();
      expect(textOf(fieldOf(opened.sheet, 'usageDate'))).toContain('isn’t in the future');
      expect(textOf(fieldOf(opened.sheet, 'note'))).toContain('This is too long.');
      expect(banner(opened.sheet)).toBe('');
      expect(focused()).toBe('usageDate');
    });

    it('sends the same id again after a lost answer, a new one after its time was refused', async () => {
      const opened = await open({ orderId: ing.id });
      await send(opened);
      const first = sent();
      first.request.error(new ProgressEvent('error'));
      await opened.refresh();
      expect(banner(opened.sheet)).toContain('Not saved');
      click(opened.sheet, 'Add usage');
      await settle();
      const second = sent();
      expect(second.body).toEqual(first.body);
      second.request.flush(
        {
          ...problem(400, ErrorCode.VALIDATION_FAILED),
          errors: { id: field('CLIENT_ID_OUT_OF_WINDOW') },
        },
        { status: 400, statusText: 'Bad Request' },
      );
      await opened.refresh();
      click(opened.sheet, 'Add usage');
      await settle();
      expect(sent().body.id).not.toBe(first.body.id);
    });

    it('reads the year again when it closes after a lost answer', async () => {
      const opened = await open({ orderId: ing.id });
      await send(opened);
      http().expectOne(POST).error(new ProgressEvent('error'));
      await opened.refresh();
      opened.ref.close();
      await opened.answerYear([{ ...ing, usedCents: 46_185 }, dkb]);
    });

    it('closes when the order is gone', async () => {
      const show = toast();
      const opened = await open({ orderId: ing.id });
      await send(opened);
      failWith(POST, 404, ErrorCode.NOT_FOUND);
      await answerRefresh(me({}, 'en'));
      await opened.answerYear([dkb]);
      await expect(opened.ref.closed).resolves.toBeUndefined();
      expect(show).toHaveBeenCalledWith('This order no longer exists.', { tone: 'warning' });
    });

    it('sends nothing offline and says why', async () => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      const { sheet } = await open({ orderId: ing.id });
      window.dispatchEvent(new Event('offline'));
      TestBed.tick();
      const save = button(sheet, 'Add usage');
      expect(save?.disabled).toBe(true);
      const reason = sheet.querySelector(`#${save?.getAttribute('aria-describedby') ?? 'none'}`);
      expect(textOf(reason)).toContain('You are offline');
      vi.restoreAllMocks();
      window.dispatchEvent(new Event('online'));
    });

    it('closes when the session ends', async () => {
      const { ref } = await open({ orderId: ing.id });
      TestBed.inject(SessionService).endLocally();
      TestBed.tick();
      await expect(ref.closed).resolves.toBeUndefined();
    });
  });

  describe('editing a usage', () => {
    const edit = (stored = usage) => open({ orderId: ing.id, usage, stored });
    async function save({ sheet, refresh }: Opened, amount: string) {
      typeInto(sheet, 'amount', amount);
      await refresh();
      click(sheet, 'Save changes');
      await answerCsrf();
    }

    it('starts with the usage, whose own amount is free for it', async () => {
      const { sheet, refresh } = await edit();
      expect(dateField(sheet).value).toBe('2026-03-31');
      expect(button(sheet, 'Save changes')?.disabled).toBe(true);
      expect(amountField(sheet)).toContain('Still free afterwards: €88.15.');
      typeInto(sheet, 'amount', '184.56');
      await refresh();
      expect(amountField(sheet)).toContain('At most €184.55 of this order is still free.');
    });

    it('sends only what has changed, never the account', async () => {
      const show = toast();
      const opened = await edit();
      typeInto(opened.sheet, 'note', '');
      await save(opened, '100');
      const request = http().expectOne(PATCH);
      expect(request.request.body).toEqual({ amountCents: 10_000, note: null });
      request.flush({ ...usage, amountCents: 10_000, note: null });
      await opened.answerYear();
      await expect(opened.ref.closed).resolves.toBe('saved');
      expect(show).toHaveBeenCalledWith('Usage saved', { tone: 'success' });
    });

    it('can send the old amount after a lost answer', async () => {
      const opened = await edit();
      await save(opened, '100');
      http().expectOne(PATCH).error(new ProgressEvent('error'));
      await opened.refresh();
      typeInto(opened.sheet, 'amount', '96.40');
      await opened.refresh();
      click(opened.sheet, 'Save changes');
      await settle();
      expect(http().expectOne(PATCH).request.body).toEqual({ amountCents: 9_640 });
    });

    it('counts the amount as it is stored now, also when it was changed elsewhere', async () => {
      const { sheet, refresh } = await edit({ ...usage, amountCents: 5_000 });
      typeInto(sheet, 'amount', '138.16');
      await refresh();
      expect(amountField(sheet)).toContain('At most €138.15 of this order is still free.');
    });

    it('says how much is free when the API knows better', async () => {
      const opened = await edit();
      await save(opened, '184');
      http()
        .expectOne(PATCH)
        .flush(...exceeded(40_000));
      await settle();
      http().expectOne(usageUrl(usage.id)).flush(usage);
      await opened.answerYear([{ ...ing, usedCents: 49_640 }, dkb]);
      expect(amountField(opened.sheet)).toContain('At most €100.00 of this order is still free.');
    });

    it('closes when the usage is gone', async () => {
      const show = toast();
      const opened = await edit();
      await save(opened, '100');
      failWith(PATCH, 404, ErrorCode.NOT_FOUND);
      await answerRefresh(me({}, 'en'));
      await opened.answerYear();
      await expect(opened.ref.closed).resolves.toBeUndefined();
      expect(show).toHaveBeenCalledWith('This usage no longer exists.', { tone: 'warning' });
    });

    describe('“Delete usage”', () => {
      const DELETE = { method: 'DELETE', url: PATCH.url };
      const RESTORE = { method: 'POST', url: `${PATCH.url}/restore` };
      const confirm = (answer = true) =>
        vi.spyOn(TestBed.inject(PnDialog), 'confirm').mockResolvedValue(answer);
      const last = (show: ReturnType<typeof toast>) =>
        show.mock.calls.at(-1) as [string, PnToastOptions];

      /** Deletes the usage; the toast then offers “Undo”. */
      async function deleted() {
        const asked = confirm();
        const show = toast();
        const opened = await edit();
        click(opened.sheet, 'Delete usage');
        await answerCsrf();
        http().expectOne(DELETE).flush(null, { status: 204, statusText: 'No Content' });
        await opened.answerYear([{ ...ing, usedCents: 31_545 }, dkb]);
        await expect(opened.ref.closed).resolves.toBe('deleted');
        return { ...opened, asked, show };
      }
      /** Taps “Undo” as Pane does: the toast leaves first. */
      async function undo() {
        // Pane shows a toast 60 ms later.
        await new Promise((resolve) => setTimeout(resolve, 80));
        const pane = TestBed.inject(PnToast);
        const action = pane.current()?.action;
        pane.dismiss();
        action?.onClick?.();
        await settle();
      }

      it('asks, deletes and offers “Undo”', async () => {
        const { asked, show } = await deleted();
        expect(asked).toHaveBeenCalledWith(
          expect.objectContaining({
            title: 'Delete the usage of €96.40?',
            confirmLabel: 'Delete usage',
            kind: 'destructive',
          }),
        );
        const [message, options] = last(show);
        expect(message).toBe('Usage deleted');
        expect(options.action?.label).toBe('Undo');
      });

      it('brings the usage back', async () => {
        const { show, answerYear } = await deleted();
        await undo();
        http().expectOne(RESTORE).flush(usage);
        await answerYear();
        expect(last(show)).toEqual(['Usage restored', { tone: 'success' }]);
      });

      it('says why it cannot come back, and reads the year again', async () => {
        const { show, answerYear } = await deleted();
        await undo();
        failWith(RESTORE, 409, ErrorCode.RESTORE_NOT_POSSIBLE);
        await answerYear();
        const [message, options] = last(show);
        expect(message).toBe('This can’t be undone anymore because the order has changed.');
        expect(options.tone).toBe('danger');
      });

      it('deletes nothing on Cancel', async () => {
        confirm(false);
        const { sheet, refresh } = await edit();
        click(sheet, 'Delete usage');
        await refresh();
        http().expectNone(DELETE);
      });

      it('says why it failed and keeps the focus', async () => {
        confirm();
        const { sheet, refresh } = await edit();
        button(sheet, 'Delete usage')?.focus();
        click(sheet, 'Delete usage');
        await answerCsrf();
        failWith(DELETE, 500, ErrorCode.INTERNAL_ERROR);
        await refresh();
        expect(banner(sheet)).toContain('Not saved');
        expect(document.activeElement).toBe(button(sheet, 'Delete usage'));
      });

      it('is done when it is gone after a lost answer', async () => {
        confirm();
        const show = toast();
        const opened = await edit();
        click(opened.sheet, 'Delete usage');
        await answerCsrf();
        http().expectOne(DELETE).error(new ProgressEvent('error'));
        await opened.refresh();
        click(opened.sheet, 'Delete usage');
        await settle();
        failWith(DELETE, 404, ErrorCode.NOT_FOUND);
        await answerRefresh(me({}, 'en'));
        await opened.answerYear();
        await expect(opened.ref.closed).resolves.toBe('deleted');
        expect(last(show)[0]).toBe('Usage deleted');
        expect(last(show)[1].action?.label).toBe('Undo');
      });

      it('says that somebody else has deleted it', async () => {
        confirm();
        const show = toast();
        const opened = await edit();
        click(opened.sheet, 'Delete usage');
        await answerCsrf();
        failWith(DELETE, 404, ErrorCode.NOT_FOUND);
        await answerRefresh(me({}, 'en'));
        await opened.answerYear();
        await expect(opened.ref.closed).resolves.toBeUndefined();
        expect(last(show)[0]).toBe('This usage no longer exists.');
      });
    });
  });
});
