import { TestBed } from '@angular/core/testing';
import { ErrorCode, type HouseholdDetail } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import {
  PRIVATE_ID,
  SHARED_ID,
  detailOf,
  openSheet,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  answerCsrf,
  click,
  failWith,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
  textOf,
} from '../../../testing/test-app';
import { SharesSheet, type SharesSheetData } from './shares-sheet';

const WG_ID = '66666666-6666-4666-8666-666666666666';
const WG = sharedSummary({ id: WG_ID, name: 'WG', role: 'member' });
const US = sharedSummary();
const SHARES_URL = '/api/exemption-holders/h1/shares';
const PUT = { method: 'PUT', url: `${SHARES_URL}/${SHARED_ID}` };
const DELETE = { method: 'DELETE', url: `${SHARES_URL}/${SHARED_ID}` };
const DATA: SharesSheetData = { householdId: PRIVATE_ID, holderId: 'h1', name: 'Alex & Sam' };

describe('B33 show in households', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((e) => e.remove());
  });

  const all = [privateSummary(), US, WG];
  const user = withHouseholds(me({}, 'en'), all, PRIVATE_ID);
  const sharesOf = (...ids: string[]) =>
    ids.map((householdId) => ({ householdId, createdAt: '2026-12-01T08:00:00.000Z' }));
  const done = (request: { method: string; url: string }) =>
    http().expectOne(request).flush(null, { status: 204, statusText: 'No Content' });
  const lost = (request: { method: string; url: string }) =>
    http().expectOne(request).error(new ProgressEvent('error'));

  async function open(
    shared: string[] = [],
    details: HouseholdDetail[] = [detailOf(US), detailOf(WG, { shareExemption: false })],
  ) {
    await startSession({}, user);
    const opened = await openSheet(SharesSheet, DATA);
    http()
      .expectOne(SHARES_URL)
      .flush(sharesOf(...shared));
    http()
      .expectOne('/api/households')
      .flush([privateSummary(), ...details]);
    await settle();
    for (const detail of details) http().expectOne(`/api/households/${detail.id}`).flush(detail);
    await opened.refresh();
    return opened;
  }
  const switches = (sheet: HTMLElement) => [
    ...sheet.querySelectorAll<HTMLButtonElement>('[role="switch"]'),
  ];
  const states = (sheet: HTMLElement) =>
    switches(sheet).map((s) => [s.getAttribute('aria-label'), s.getAttribute('aria-checked')]);
  const isOn = (sheet: HTMLElement) => switches(sheet)[0]?.getAttribute('aria-checked') === 'true';
  const tap = (sheet: HTMLElement) => switches(sheet)[0]?.click();
  const banner = (sheet: HTMLElement) => textOf(sheet.querySelector('pn-banner'));

  it('has a switch per shared household and says whether it shows the tax exemption', async () => {
    const { sheet } = await open([WG_ID]);
    expect(textOf(sheet)).toContain('Tax exemption of Alex & Sam');
    expect(states(sheet)).toEqual([
      ['Wir zwei', 'false'],
      ['WG', 'true'],
    ]);
    expect([...sheet.querySelectorAll('.pn-row-sub')].map(textOf)).toEqual([
      'Tax exemption switched on in the household',
      'Tax exemption switched off in the household',
    ]);
    expect(textOf(sheet)).toContain('they cannot change anything');
    expect(textOf(sheet)).toContain('the usage with your notes');
  });

  it('has none without a shared household', async () => {
    const { sheet } = await open([], []);
    expect(textOf(sheet)).toContain('You are not a member of a shared household yet.');
    expect(textOf(sheet)).not.toContain('Members see');
    expect(switches(sheet)).toEqual([]);
  });

  it('saves a switch at once, without a body', async () => {
    const { sheet, refresh } = await open();
    tap(sheet);
    await answerCsrf();
    const request = http().expectOne(PUT);
    expect(request.request.body).toBeNull();
    request.flush(null, { status: 204, statusText: 'No Content' });
    await refresh();
    expect(isOn(sheet)).toBe(true);
    tap(sheet);
    await settle();
    done(DELETE);
    await refresh();
    expect(isOn(sheet)).toBe(false);
  });

  it('ends with what the user sees last after quick taps, one request after the other', async () => {
    const { sheet, refresh } = await open();
    tap(sheet);
    await refresh();
    await answerCsrf();
    tap(sheet);
    await refresh();
    expect(isOn(sheet)).toBe(false);
    // The second change waits for the first.
    http().expectNone(DELETE);
    done(PUT);
    await settle();
    done(DELETE);
    await refresh();
    expect(isOn(sheet)).toBe(false);
  });

  it('turns back when it was refused, says so and keeps the focus', async () => {
    const { sheet, refresh } = await open();
    switches(sheet)[0]?.focus();
    tap(sheet);
    await answerCsrf();
    failWith(PUT, 429, ErrorCode.RATE_LIMITED, { headers: { 'Retry-After': '30' } });
    await refresh();
    expect(isOn(sheet)).toBe(false);
    expect(banner(sheet)).toContain('Not saved');
    expect(document.activeElement).toBe(switches(sheet)[0]);
  });

  describe('a lost answer', () => {
    it('is saved when the shares say so', async () => {
      const { sheet, refresh } = await open();
      tap(sheet);
      await answerCsrf();
      lost(PUT);
      await settle();
      http().expectOne(SHARES_URL).flush(sharesOf(SHARED_ID));
      await refresh();
      expect(isOn(sheet)).toBe(true);
      expect(banner(sheet)).toBe('');
    });

    it('turns back when they do not', async () => {
      const { sheet, refresh } = await open();
      tap(sheet);
      await answerCsrf();
      lost(PUT);
      await settle();
      http().expectOne(SHARES_URL).flush([]);
      await refresh();
      expect(isOn(sheet)).toBe(false);
      expect(banner(sheet)).toContain('Not saved');
    });

    it('shows what was last known when the shares cannot be read either', async () => {
      const { sheet, refresh } = await open([SHARED_ID]);
      tap(sheet);
      await answerCsrf();
      tap(sheet);
      lost(DELETE);
      await settle();
      lost(PUT);
      await settle();
      http().expectOne(SHARES_URL).error(new ProgressEvent('error'));
      await refresh();
      // Never “off” while the household may still see it.
      expect(isOn(sheet)).toBe(true);
      expect(banner(sheet)).toContain('Not saved');

      // What the API has is unknown, so “off” is sent whatever was known.
      tap(sheet);
      await settle();
      done(DELETE);
      await refresh();
      expect(isOn(sheet)).toBe(false);
    });

    it('never leaves a share that the user has switched off again', async () => {
      const { sheet, refresh } = await open();
      tap(sheet);
      await answerCsrf();
      tap(sheet);
      // Stored or not: “off” is sent all the same.
      lost(PUT);
      await settle();
      done(DELETE);
      await refresh();
      expect(isOn(sheet)).toBe(false);
      expect(banner(sheet)).toBe('');
    });
  });

  it('drops a household the user is no longer a member of (404)', async () => {
    const { sheet, refresh } = await open();
    tap(sheet);
    await answerCsrf();
    failWith(PUT, 404, ErrorCode.NOT_FOUND);
    await settle();
    // The rights and the sheet are read again at the same time.
    http()
      .expectOne('/api/auth/me')
      .flush(withHouseholds(me({}, 'en'), [privateSummary(), WG], PRIVATE_ID));
    await settle();
    http().expectOne(SHARES_URL).flush([]);
    http()
      .match('/api/households')
      .forEach((request) => request.flush([privateSummary(), WG]));
    await settle();
    http().expectOne(`/api/households/${WG_ID}`).flush(detailOf(WG));
    await refresh();
    expect(states(sheet)).toEqual([['WG', 'false']]);
    expect(banner(sheet)).toContain('This household is no longer available to you.');
  });

  it('closes with a message when the holder no longer exists', async () => {
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    await startSession({}, user);
    const { ref } = await openSheet(SharesSheet, DATA);
    failWith(SHARES_URL, 404, ErrorCode.NOT_FOUND);
    http().match('/api/households')[0]?.flush([privateSummary()]);
    await ref.closed;
    expect(toast).toHaveBeenCalledWith('This tax exemption no longer exists.', { tone: 'warning' });
    // The rights and the lists are read again.
    await settle();
    http().match(() => true);
  });

  it('can be read again after an error', async () => {
    await startSession({}, user);
    const { sheet, refresh } = await openSheet(SharesSheet, DATA);
    failWith(SHARES_URL, 500, ErrorCode.INTERNAL_ERROR);
    http().expectOne('/api/households').flush([privateSummary()]);
    await refresh();
    click(sheet, 'Retry');
    await settle();
    http().expectOne(SHARES_URL).flush([]);
    http().expectOne('/api/households').flush([privateSummary()]);
    await refresh();
    expect(textOf(sheet)).toContain('not a member of a shared household');
  });

  it('cannot be changed offline and says why', async () => {
    const { sheet, refresh } = await open();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await refresh();
    expect(switches(sheet).every((s) => s.disabled)).toBe(true);
    expect(textOf(sheet)).toContain('You are offline.');
    vi.restoreAllMocks();
    window.dispatchEvent(new Event('online'));
  });

  it('says in a toast that a change failed after the sheet was closed', async () => {
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    const { sheet, ref } = await open();
    tap(sheet);
    await answerCsrf();
    ref.close();
    await ref.closed;
    failWith(PUT, 500, ErrorCode.INTERNAL_ERROR);
    await settle();
    http().expectOne(SHARES_URL).flush([]);
    await settle();
    expect(toast.mock.lastCall?.[1]).toEqual({ tone: 'danger' });
    http().match(() => true);
  });
});
