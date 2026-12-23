import { TestBed } from '@angular/core/testing';
import {
  DEFAULT_PAGE_VIEWS,
  ErrorCode,
  HOME_SECTIONS,
  type HomeSection,
  type MeResponse,
} from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import {
  PRIVATE_ID,
  SHARED_ID,
  answerRefresh,
  openSheet,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import { withoutLoadingStates } from '../../../testing/loading-states';
import { overviewInfo } from '../../../testing/overview';
import {
  answerCsrf,
  button,
  click,
  failWith,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
  textOf,
} from '../../../testing/test-app';
import { SessionService } from '../../core/auth/session.service';
import { OverviewService } from '../../core/overview/overview.service';
import { ViewSheet, type ViewSheetData } from './view-sheet';

const PATCH = { method: 'PATCH', url: '/api/me/preferences' };
const OVERVIEW = `/api/households/${PRIVATE_ID}/overview`;
const DEFAULTS: HomeSection[] = ['keyFigures', 'goalsDue', 'recentBookings'];

describe('B23 view of the overview', () => {
  withoutLoadingStates();
  beforeEach(() =>
    TestBed.configureTestingModule({ providers: provideTestApp({ overview: 'backend' }) }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
    document.body.querySelectorAll('.pn-sheet').forEach((sheet) => sheet.remove());
  });

  const user = withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], PRIVATE_ID);

  async function open(data: Partial<ViewSheetData<'home'>> = {}, session: MeResponse = user) {
    await startSession({}, session);
    return openSheet<true>(ViewSheet, {
      page: 'home',
      householdId: PRIVATE_ID,
      householdName: 'Private',
      offered: HOME_SECTIONS,
      visible: DEFAULTS,
      update: () => TestBed.inject(OverviewService).load(),
      ...data,
    } satisfies ViewSheetData<'home'>);
  }
  const switches = (sheet: HTMLElement) => [
    ...sheet.querySelectorAll<HTMLButtonElement>('[role="switch"]'),
  ];
  const on = (sheet: HTMLElement) =>
    switches(sheet)
      .filter((one) => one.getAttribute('aria-checked') === 'true')
      .map((one) => one.getAttribute('aria-label'));
  const toggle = (sheet: HTMLElement, label: string) =>
    switches(sheet)
      .find((one) => one.getAttribute('aria-label') === label)
      ?.click();
  /** The body of the request that saves; the caller answers it. */
  const saving = () => {
    const request = http().expectOne(PATCH);
    const { pageViews } = request.request.body as { pageViews: Record<string, { home: unknown }> };
    expect(Object.keys(pageViews)).toEqual([PRIVATE_ID]);
    return { home: pageViews[PRIVATE_ID]?.home, request };
  };
  const goOffline = () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
  };

  it('has a switch per section in the order of the page and names the household', async () => {
    const { sheet } = await open();
    expect(textOf(sheet)).toContain('only to you and the household “Private”');
    expect(switches(sheet).map((one) => one.getAttribute('aria-label'))).toEqual([
      'Key figures',
      'Goals coming due',
      'Recent transactions',
      'Deposits per month',
      'Saved over time',
      'Savings rates per month',
    ]);
    expect(on(sheet)).toEqual(['Key figures', 'Goals coming due', 'Recent transactions']);
  });

  it('offers only what the household shares', async () => {
    const { sheet } = await open({ offered: ['keyFigures'] });
    expect(switches(sheet).map((one) => one.getAttribute('aria-label'))).toEqual(['Key figures']);
  });

  it('saves only the changes, reads the overview again and then closes', async () => {
    const { sheet, ref, refresh } = await open();
    toggle(sheet, 'Goals coming due');
    toggle(sheet, 'Saved over time');
    // There and back again is no change.
    toggle(sheet, 'Key figures');
    toggle(sheet, 'Key figures');
    await refresh();
    click(sheet, 'Done');
    await answerCsrf();
    const { home, request } = saving();
    expect(home).toEqual({ goalsDue: false, savedOverTime: true });
    request.flush({});
    await settle();
    http().expectOne(OVERVIEW).flush(overviewInfo());
    expect(await ref.closed).toBe(true);
  });

  it('closes without a request when nothing changed', async () => {
    const { sheet, ref } = await open();
    click(sheet, 'Done');
    expect(await ref.closed).toBeUndefined();
  });

  it('“Reset” shows the defaults, and “Done” saves them', async () => {
    const { sheet, ref, refresh } = await open({ visible: ['savedOverTime'] });
    click(sheet, 'Reset');
    await refresh();
    expect(on(sheet)).toEqual(['Key figures', 'Goals coming due', 'Recent transactions']);
    click(sheet, 'Done');
    await answerCsrf();
    const { home, request } = saving();
    expect(home).toBeNull();
    request.flush({});
    await settle();
    http().expectOne(OVERVIEW).flush(overviewInfo());
    expect(await ref.closed).toBe(true);
  });

  it('saves every section when something changes after “Reset”', async () => {
    const { sheet, refresh } = await open({ offered: ['keyFigures'], visible: DEFAULTS });
    click(sheet, 'Reset');
    toggle(sheet, 'Key figures');
    await refresh();
    click(sheet, 'Done');
    await answerCsrf();
    const { home, request } = saving();
    // Also those this household does not share now: they are back to their defaults.
    expect(home).toEqual({ ...DEFAULT_PAGE_VIEWS.home, keyFigures: false });
    request.flush({});
    await settle();
    http().expectOne(OVERVIEW).flush(overviewInfo());
  });

  it('keeps the choice when saving failed, says so and sends it again', async () => {
    const { sheet, refresh } = await open();
    toggle(sheet, 'Goals coming due');
    click(sheet, 'Done');
    await answerCsrf();
    failWith(PATCH, 429, ErrorCode.RATE_LIMITED, { headers: { 'Retry-After': '30' } });
    await refresh();
    expect(textOf(sheet.querySelector('pn-banner'))).toContain('Not saved');
    expect(textOf(sheet.querySelector('pn-banner'))).toContain('30 seconds');
    expect(on(sheet)).toEqual(['Key figures', 'Recent transactions']);
    expect(document.activeElement).toBe(button(sheet, 'Done'));
    click(sheet, 'Done');
    await settle();
    const { home, request } = saving();
    expect(home).toEqual({ goalsDue: false });
    request.flush({});
    await settle();
    http().expectOne(OVERVIEW).flush(overviewInfo());
  });

  describe('after a lost answer', () => {
    async function lose() {
      const opened = await open();
      toggle(opened.sheet, 'Goals coming due');
      click(opened.sheet, 'Done');
      await answerCsrf();
      http().expectOne(PATCH).error(new ProgressEvent('error'));
      await opened.refresh();
      expect(textOf(opened.sheet.querySelector('pn-banner'))).toContain('Not saved');
      return opened;
    }

    it('sends a section that was changed back as well, as the change may be stored', async () => {
      const { sheet, refresh } = await lose();
      toggle(sheet, 'Goals coming due');
      await refresh();
      click(sheet, 'Done');
      await settle();
      const { home, request } = saving();
      expect(home).toEqual({ goalsDue: true });
      request.flush({});
      await settle();
      http().expectOne(OVERVIEW).flush(overviewInfo());
    });

    it('reads the overview again when the sheet is closed', async () => {
      const { ref } = await lose();
      ref.close();
      await settle();
      http().expectOne(OVERVIEW).flush(overviewInfo());
    });
  });

  it('reads the overview again when the sheet was closed before the answer came', async () => {
    const { sheet, ref } = await open();
    toggle(sheet, 'Goals coming due');
    click(sheet, 'Done');
    await answerCsrf();
    ref.close();
    saving().request.flush({});
    await settle();
    http().expectOne(OVERVIEW).flush(overviewInfo());
  });

  it('cannot save offline and says why', async () => {
    const { sheet, refresh } = await open();
    goOffline();
    await refresh();
    const done = button(sheet, 'Done');
    expect(done?.disabled).toBe(true);
    const hint = sheet.querySelector(`#${done?.getAttribute('aria-describedby')}`);
    expect(textOf(hint)).toContain('You are offline');
  });

  it('closes when the household is gone, with a message', async () => {
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    const { sheet, ref } = await open();
    toggle(sheet, 'Goals coming due');
    click(sheet, 'Done');
    await answerCsrf();
    failWith(PATCH, 404, ErrorCode.NOT_FOUND);
    expect(await ref.closed).toBeUndefined();
    expect(toast).toHaveBeenCalledWith('This household is no longer available to you.', {
      tone: 'warning',
    });
    await answerRefresh(withHouseholds(user, [sharedSummary()], SHARED_ID));
  });

  it('closes when the session ends, and shows nothing of a request on its way', async () => {
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    const { sheet, ref, refresh } = await open();
    toggle(sheet, 'Goals coming due');
    click(sheet, 'Done');
    await answerCsrf();
    http().expectOne(PATCH);
    TestBed.inject(SessionService).endLocally();
    await refresh();
    expect(await ref.closed).toBeUndefined();
    expect(toast).not.toHaveBeenCalled();
  });
});
