import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { type MeResponse, type NotificationListResponse, pageViews } from '@fintrack/shared';
import { GOAL_ID, SAVINGS_ID, accountInfo, goalInfo } from '../../../testing/accounts';
import {
  SHARED_ID,
  detailOf,
  invitationInfo,
  memberInfo,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  newDevice,
  openApp,
  removeDevice,
  settleStore,
  startOffline,
} from '../../../testing/offline';
import { button, http, me, startSession, textOf } from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { FormatService } from '../format/format.service';
import { Connectivity } from '../network/connectivity';
import { SessionService } from '../auth/session.service';

const USER: MeResponse = withHouseholds(
  me({ name: 'Ann' }, 'en'),
  [privateSummary(), sharedSummary()],
  SHARED_ID,
);
const HOUSEHOLD = `/api/households/${SHARED_ID}`;
const BELL: NotificationListResponse = { items: [], unreadCount: 3 };

/** What the API answers to a page; everything else is not there. */
const ANSWERS: Record<string, object> = {
  '/api/auth/me': USER,
  '/api/households': USER.households,
  '/api/notifications': BELL,
  [HOUSEHOLD]: detailOf(sharedSummary()),
  [`${HOUSEHOLD}/members`]: [memberInfo(), memberInfo({ userId: 'x', name: 'Zoe' })],
  [`${HOUSEHOLD}/invitations?page=1&pageSize=100`]: { items: [invitationInfo()] },
  [`${HOUSEHOLD}/accounts`]: [accountInfo({ name: 'Rainy day' })],
  [`${HOUSEHOLD}/goals`]: [goalInfo({ name: 'Portugal' })],
  [`/api/accounts/${SAVINGS_ID}`]: accountInfo({ name: 'Rainy day', householdId: SHARED_ID }),
  [`/api/accounts/${SAVINGS_ID}/goals`]: [goalInfo({ name: 'Portugal' })],
  [`${HOUSEHOLD}/bookings?accountId=${SAVINGS_ID}&pageSize=5`]: { items: [], total: 0 },
  '/api/me/preferences': { pageViews: { [SHARED_ID]: pageViews({ account: { details: false } }) } },
};

describe('pages without a connection', { timeout: 20_000 }, () => {
  let harness: RouterTestingHarness;
  const root = () => harness.routeNativeElement!;
  const refresh = async () => {
    await settleStore();
    harness.detectChanges();
  };

  /** Answers everything that is open, and what follows from it. */
  async function answerAll(): Promise<void> {
    for (let round = 0; round < 4; round++) {
      for (const request of http().match(() => true)) {
        if (request.cancelled) continue;
        const body = ANSWERS[request.request.urlWithParams];
        if (body) request.flush(body);
        else request.flush(null, { status: 500, statusText: 'Error' });
      }
      await refresh();
    }
  }

  async function open(url: string): Promise<void> {
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    await until(refresh, () => root().querySelector('ft-offline-banner, ft-load-problem') !== null);
    // What the device does not have waits until it is known whether FinTrack is back: it is not.
    for (const request of http().match('/api/auth/me')) {
      if (request.cancelled) continue;
      request.flush(null, { status: 502, statusText: 'Proxy' });
    }
    await refresh();
  }

  /** The page behind the shell comes in a chunk of its own. */
  async function until(step: () => Promise<void>, isThere: () => boolean): Promise<void> {
    const end = Date.now() + 10_000;
    do await step();
    while (!isThere() && Date.now() < end);
    expect(isThere()).toBe(true);
  }

  /** Opens `url` with a connection, then starts the app again without one. */
  async function openedBefore(...urls: string[]): Promise<void> {
    openApp({ routes });
    await startSession({}, USER);
    harness = await RouterTestingHarness.create();
    for (const url of urls) {
      await harness.navigateByUrl(url);
      await until(answerAll, () => root().querySelector('ft-page-header') !== null);
      await answerAll();
    }
    openApp({ routes });
    await startOffline(502);
  }

  beforeEach(newDevice);
  afterEach(() => {
    TestBed.resetTestingModule();
    removeDevice();
  });

  it('shows the accounts with the time of the data, the bell, and no way to change anything', async () => {
    await openedBefore('/accounts');
    await open('/accounts');
    expect(textOf(root())).toContain('Rainy day');
    const banner = textOf(root().querySelector('ft-offline-banner'));
    expect(banner).toMatch(/^FinTrack can’t be reached ?As of: today, \d\d:\d\d\. You can make/);
    expect(root().querySelector('[aria-label*="3"]')).not.toBeNull();
    const add = root().querySelector<HTMLButtonElement>('[aria-label="New account"]');
    expect(add === null || add.disabled || add.getAttribute('aria-disabled') === 'true').toBe(true);
    http().match(() => true);
  });

  it('S07 leaves out the sections that the user switched off (B23)', async () => {
    await openedBefore(`/accounts/${SAVINGS_ID}`);
    await open(`/accounts/${SAVINGS_ID}`);
    await until(refresh, () => root().querySelector('section') !== null);
    expect([...root().querySelectorAll('section h2')].map(textOf)).toEqual([
      'Savings goals using this account',
      'Recent transactions',
    ]);
    http().match(() => true);
  });

  it('names the missing network where there is none', async () => {
    const network = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await openedBefore('/accounts');
    await open('/accounts');
    expect(textOf(root().querySelector('ft-offline-banner'))).toMatch(/^You are offline ?As of/);
    network.mockRestore();
  });

  it('says so on a page that was never opened, with a way back and without “Retry”', async () => {
    await openedBefore('/accounts');
    await open(`/goals/${GOAL_ID}`);
    expect(textOf(root())).toContain('Not available offline');
    expect(textOf(root())).toContain('This page hasn’t been opened yet.');
    expect(button(root(), 'Retry')).toBeUndefined();
    button(root(), 'Back')!.click();
    await until(refresh, () => TestBed.inject(Router).url === '/goals');
  });

  it('S13 shows household and members, and that invitations are not kept', async () => {
    await openedBefore('/household');
    await open('/household');
    expect(textOf(root())).toContain('Zoe');
    expect(textOf(root())).toContain('Invitations are not available offline.');
    expect(textOf(root())).not.toContain('No open invitations');
  });

  it('reads the page again once FinTrack answers, and the title takes the focus of “Back”', async () => {
    await openedBefore('/accounts');
    await open('/household');
    expect(textOf(root())).toContain('Not available offline');
    document.body.append(harness.fixture.nativeElement as Node);
    button(root(), 'Back')!.focus();
    // It asks by itself from time to time.
    await vi.waitFor(() => http().expectOne('/api/auth/me').flush(USER), { timeout: 8_000 });
    await refresh();
    await answerAll();
    expect(TestBed.inject(Connectivity).online()).toBe(true);
    expect(textOf(root())).toContain('Zoe');
    expect(root().querySelector('ft-offline-banner')).toBeNull();
    expect(
      document.activeElement?.getAttribute('aria-level') ?? document.activeElement?.tagName,
    ).toMatch(/^(1|H1)$/);
  });

  it('writes the time of the data inside a sentence', () => {
    openApp();
    const format = TestBed.inject(FormatService);
    const now = new Date();
    now.setHours(9, 7);
    expect(format.asOf(now)).toBe('today, 09:07');
    expect(format.asOf(new Date(2020, 10, 28, 9, 7))).toMatch(/28 November 2020, 09:07$/);
  });

  it('never takes the user of the device for signed in by mistake', async () => {
    openApp({ routes });
    await startOffline(502);
    expect(TestBed.inject(SessionService).user()).toBeNull();
    expect(TestBed.inject(SessionService).unavailable()).toBe(true);
  });
});
