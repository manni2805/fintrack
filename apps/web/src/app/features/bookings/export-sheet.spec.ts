import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import { CASH_ID, GOAL_ID, SAVINGS_ID } from '../../../testing/accounts';
import { PRIVATE_ID, openSheet } from '../../../testing/households';
import { withoutLoadingStates } from '../../../testing/loading-states';
import {
  button,
  click,
  focused,
  http,
  me,
  problem,
  provideTestApp,
  startSession,
  textOf,
} from '../../../testing/test-app';
import type { BookingFilter } from '../../core/bookings/bookings.service';
import { ExportSheet, type ExportSheetData } from './export-sheet';
import { COARSE_POINTER } from './file-delivery';

const LIST = `/api/households/${PRIVATE_ID}/bookings`;
const EXPORT = `${LIST}/export`;
const OTHER_GOAL = '0193c000-0000-7000-8000-0000000000a2';

describe('B11 export transactions', () => {
  withoutLoadingStates();
  let coarse: boolean;
  let downloads: string[];

  beforeEach(() => {
    coarse = false;
    downloads = [];
    TestBed.configureTestingModule({
      providers: [...provideTestApp(), { provide: COARSE_POINTER, useFactory: () => coarse }],
    });
    Object.defineProperty(URL, 'createObjectURL', { value: () => 'blob:x', configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: () => undefined, configurable: true });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads.push(this.download);
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
    for (const name of ['canShare', 'share'] as const) Reflect.deleteProperty(navigator, name);
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  const names = {
    accountNames: new Map([
      [SAVINGS_ID, 'Tagesgeld Urlaub'],
      [CASH_ID, 'Spardose'],
    ]),
    goalNames: new Map([
      [GOAL_ID, 'Urlaub Portugal'],
      [OTHER_GOAL, 'Auto'],
    ]),
  };

  async function open(filter: BookingFilter = {}, more: Partial<ExportSheetData> = {}) {
    await startSession({}, me({}, 'en'));
    const data: ExportSheetData = { householdId: PRIVATE_ID, filter, ...names, ...more };
    return openSheet<boolean>(ExportSheet, data);
  }

  /** Answers the count; `params` is what the sheet sends. */
  async function answerCount(
    refresh: () => Promise<void>,
    total: number,
    params = 'page=1&pageSize=1',
  ) {
    const request = http().expectOne(({ url }) => url === LIST);
    expect(request.request.params.toString()).toBe(params);
    request.flush({ items: [], total, page: 1, pageSize: 1 });
    await refresh();
  }

  function answerFile(params: string, name = 'fintrack-transactions-2026.pdf') {
    const request = http().expectOne(({ url }) => url === EXPORT);
    expect(request.request.params.toString()).toBe(params);
    request.flush(new Blob(['%PDF'], { type: 'application/pdf' }), {
      headers: { 'Content-Disposition': `attachment; filename="${name}"` },
    });
  }

  function failFile(status: number, code: ErrorCode, more: Record<string, unknown> = {}) {
    const body = { ...problem(status, code), ...more };
    http()
      .expectOne(({ url }) => url === EXPORT)
      .flush(new Blob([JSON.stringify(body)], { type: 'application/problem+json' }), {
        status,
        statusText: 'Error',
        headers: {
          'Content-Type': 'application/problem+json',
          ...(status === 429 && { 'Retry-After': '120' }),
        },
      });
  }

  const rows = (sheet: HTMLElement) =>
    [...sheet.querySelectorAll('pn-list-row')].map((row) => [
      textOf(row.querySelector('.pn-row-title')),
      textOf(row.querySelector('.pn-row-value')),
    ]);
  const status = (sheet: HTMLElement) => textOf(sheet.querySelector('[role="status"]'));
  const formats = (sheet: HTMLElement) =>
    [...sheet.querySelectorAll('pn-segmented [role="radio"]')].map(
      (option) => `${textOf(option)}${option.getAttribute('aria-checked') === 'true' ? ' ✓' : ''}`,
    );
  const download = (sheet: HTMLElement) => button(sheet, 'Download');
  const describedBy = (sheet: HTMLElement, target?: HTMLElement) =>
    textOf(sheet.querySelector(`#${target?.getAttribute('aria-describedby')}`));

  it('sums up the filters of S08, counts what goes into the file and offers PDF first', async () => {
    const filter: BookingFilter = {
      year: [2025, 2026],
      month: [11, 12],
      accountId: [SAVINGS_ID, CASH_ID],
      goalId: [GOAL_ID],
      type: 'in',
    };
    const { sheet, refresh } = await open(filter);
    expect(rows(sheet)).toEqual([
      ['Year', '2025, 2026'],
      ['Month', 'November, December'],
      ['Account', 'Tagesgeld Urlaub, Spardose'],
      ['Savings goal', 'Urlaub Portugal'],
      ['Type', 'Paid in'],
    ]);
    expect(sheet.querySelector('.pn-list-foot')?.textContent?.trim()).toBe('');
    expect(status(sheet)).toBe('');
    await answerCount(
      refresh,
      1_234,
      `year=2025&year=2026&month=11&month=12&accountId=${SAVINGS_ID}&accountId=${CASH_ID}&goalId=${GOAL_ID}&type=in&page=1&pageSize=1`,
    );
    expect(status(sheet)).toBe('1,234 transactions in the export');
    expect(textOf(sheet.querySelector('pn-field-group'))).toContain('Format');
    expect(formats(sheet)).toEqual(['CSV', 'PDF ✓']);
    expect(download(sheet)?.disabled).toBe(false);
  });

  it('says “All” without a year or month, and has no rows for filters that are not set', async () => {
    const { sheet, refresh } = await open();
    await answerCount(refresh, 1);
    expect(rows(sheet)).toEqual([
      ['Year', 'All'],
      ['Month', 'All'],
    ]);
    expect(status(sheet)).toBe('1 transaction in the export');
  });

  it('names the goal, the cycle and the type of S04', async () => {
    const filter: BookingFilter = { goalId: [GOAL_ID], cycleNo: 2, type: 'out' };
    const { sheet, refresh } = await open(filter, { goal: { name: 'Urlaub Portugal', cycle: 2 } });
    await answerCount(refresh, 3, `goalId=${GOAL_ID}&cycleNo=2&type=out&page=1&pageSize=1`);
    expect(rows(sheet)).toEqual([
      ['Savings goal', 'Urlaub Portugal'],
      ['Cycle', '2'],
      ['Type', 'Paid out'],
    ]);
  });

  it('has no cycle row for every cycle of a goal', async () => {
    const { sheet, refresh } = await open(
      { goalId: [GOAL_ID] },
      { goal: { name: 'Urlaub Portugal', cycle: null } },
    );
    await answerCount(refresh, 3, `goalId=${GOAL_ID}&page=1&pageSize=1`);
    expect(rows(sheet)).toEqual([['Savings goal', 'Urlaub Portugal']]);
  });

  it('downloads the file with the filters, the format and the language, then closes', async () => {
    const { sheet, refresh, ref } = await open({ year: [2026], type: 'in' });
    await answerCount(refresh, 4, 'year=2026&type=in&page=1&pageSize=1');
    sheet.querySelectorAll<HTMLElement>('pn-segmented [role="radio"]')[0]?.click();
    await refresh();
    click(sheet, 'Download');
    await refresh();
    answerFile('year=2026&type=in&format=csv&lang=en', 'fintrack-transactions-2026.csv');
    await refresh();
    expect(downloads).toEqual(['fintrack-transactions-2026.csv']);
    expect(await ref.closed).toBe(true);
  });

  it('sends it once, however often the button is pressed', async () => {
    const { sheet, refresh, ref } = await open();
    await answerCount(refresh, 4);
    const action = download(sheet);
    action?.click();
    action?.click();
    sheet.querySelector('form')?.requestSubmit();
    await refresh();
    expect(action?.disabled).toBe(true);
    answerFile('format=pdf&lang=en');
    await refresh();
    expect(await ref.closed).toBe(true);
    expect(downloads).toHaveLength(1);
  });

  describe('on a phone or tablet that shares files', () => {
    let share: ReturnType<typeof vi.fn>;
    beforeEach(() => {
      coarse = true;
      share = vi.fn(() => Promise.resolve());
      Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
      Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    });

    it('offers “Share” and hands the file to the share sheet', async () => {
      const { sheet, refresh, ref } = await open();
      await answerCount(refresh, 4);
      expect(download(sheet)).toBeUndefined();
      click(sheet, 'Share');
      await refresh();
      answerFile('format=pdf&lang=en');
      await refresh();
      expect(await ref.closed).toBe(true);
      const shared = share.mock.calls[0]?.[0] as { files: File[] };
      expect(shared.files.map(({ name }) => name)).toEqual(['fintrack-transactions-2026.pdf']);
      expect(downloads).toEqual([]);
    });

    it('stays open and quiet when the user cancels sharing', async () => {
      share.mockRejectedValue(new DOMException('cancelled', 'AbortError'));
      const { sheet, refresh } = await open();
      await answerCount(refresh, 4);
      click(sheet, 'Share');
      await refresh();
      answerFile('format=pdf&lang=en');
      await refresh();
      expect(sheet.isConnected).toBe(true);
      expect(sheet.querySelector('pn-banner')).toBeNull();
      expect(button(sheet, 'Share')?.disabled).toBe(false);
      expect(downloads).toEqual([]);
    });
  });

  it('sends nothing above the limit and says why at the disabled button', async () => {
    const { sheet, refresh } = await open({ year: [2026] });
    await answerCount(refresh, 12_345, 'year=2026&page=1&pageSize=1');
    const action = download(sheet);
    expect(action?.disabled).toBe(true);
    expect(describedBy(sheet, action)).toBe(
      'An export can hold at most 10,000 transactions, this filter has 12,345. Narrow the filter.',
    );
    sheet.querySelector('form')?.requestSubmit();
    await refresh();
    http().expectNone(({ url }) => url === EXPORT);
  });

  it('sends nothing for a filter without transactions and says why at the disabled button', async () => {
    const { sheet, refresh } = await open({ type: 'out' });
    await answerCount(refresh, 0, 'type=out&page=1&pageSize=1');
    const action = download(sheet);
    expect(action?.disabled).toBe(true);
    expect(describedBy(sheet, action)).toBe('There are no transactions for this filter.');
    sheet.querySelector('form')?.requestSubmit();
    await refresh();
    http().expectNone(({ url }) => url === EXPORT);
  });

  it('can still export when the number could not be read', async () => {
    const { sheet, refresh, ref } = await open();
    http()
      .expectOne(({ url }) => url === LIST)
      .flush(problem(500, ErrorCode.INTERNAL_ERROR), { status: 500, statusText: 'Error' });
    await refresh();
    expect(status(sheet)).toBe('');
    const action = download(sheet);
    expect(action?.disabled).toBe(false);
    expect(action?.getAttribute('aria-describedby')).toBeNull();
    action?.click();
    await refresh();
    answerFile('format=pdf&lang=en');
    await refresh();
    expect(await ref.closed).toBe(true);
  });

  it.each([
    [
      422,
      ErrorCode.EXPORT_TOO_LARGE,
      { params: { limit: 10_000, count: 10_001 } },
      'An export can hold at most 10,000 transactions, this filter has 10,001. Narrow the filter.',
    ],
    [429, ErrorCode.RATE_LIMITED, {}, 'Too many attempts. Try again in 2 minutes.'],
    [503, ErrorCode.EXPORT_BUSY, {}, 'A PDF is being created right now. Try again in a moment.'],
  ])(
    'says why a %s failed, in the sheet, and lets the user try again',
    async (code, error, more, text) => {
      const { sheet, refresh, ref } = await open();
      await answerCount(refresh, 4);
      click(sheet, 'Download');
      await refresh();
      failFile(code, error, more);
      await refresh();
      expect(textOf(sheet.querySelector('pn-banner'))).toBe(text);
      const action = download(sheet);
      expect(action?.disabled).toBe(false);
      expect(focused()).toBe('Download');
      action?.click();
      await refresh();
      answerFile('format=pdf&lang=en');
      await refresh();
      expect(await ref.closed).toBe(true);
    },
  );

  it('disables the button with the offline line once the connection is gone', async () => {
    const { sheet, refresh } = await open();
    await answerCount(refresh, 4);
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await refresh();
    const action = download(sheet);
    expect(action?.disabled).toBe(true);
    expect(sheet.querySelector('.pn-sheet-offline')).not.toBeNull();
    expect(describedBy(sheet, action)).toBe(
      'You are offline. You can make changes again once you are online.',
    );
    onLine.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await refresh();
    expect(download(sheet)?.disabled).toBe(false);
  });

  it('counts only once online, when it was opened offline', async () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    const { sheet, refresh } = await open();
    http().expectNone(({ url }) => url === LIST);
    expect(download(sheet)?.disabled).toBe(true);
    onLine.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await refresh();
    await answerCount(refresh, 2);
    expect(status(sheet)).toBe('2 transactions in the export');
  });

  it('takes the focus into the sheet, which is named by its title', async () => {
    const { sheet, refresh } = await open();
    await answerCount(refresh, 4);
    const dialog = sheet.closest('[role="dialog"]') ?? sheet;
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(textOf(document.getElementById(dialog.getAttribute('aria-labelledby') ?? ''))).toBe(
      'Sheet',
    );
  });
});
