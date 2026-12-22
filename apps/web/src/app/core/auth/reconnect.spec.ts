import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared';
import {
  SHARED_ID,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import { accountInfo } from '../../../testing/accounts';
import {
  answer,
  answerMe,
  newDevice,
  noAnswer,
  onDevice,
  openApp,
  removeDevice,
  settleStore,
  startOffline,
} from '../../../testing/offline';
import { failWith, http, me, settle, startSession } from '../../../testing/test-app';
import { AccountsService } from '../accounts/accounts.service';
import { Connectivity } from '../network/connectivity';
import { NO_ANSWER_AFTER_MS } from '../offline/offline.interceptor';
import { Reconnect } from './reconnect';
import { ReloginService } from './relogin.service';
import { SessionService } from './session.service';

const ME = '/api/auth/me';
const ACCOUNTS = `/api/households/${SHARED_ID}/accounts`;
const A = withHouseholds(me({ name: 'Ann' }), [privateSummary(), sharedSummary()], SHARED_ID);
const B = me({ id: '99999999-9999-4999-8999-999999999999', name: 'Ben' });

describe('Reconnect', () => {
  const user = () => TestBed.inject(SessionService).user()?.name;
  const online = () => TestBed.inject(Connectivity).online();
  const accounts = () => TestBed.inject(AccountsService);
  let navigate: ReturnType<typeof vi.spyOn>;
  let returned: number;

  /** Ann has seen her accounts; now the app starts without FinTrack. */
  async function startWithoutFinTrack(): Promise<void> {
    openApp();
    await startSession({}, A);
    const loading = accounts().load();
    await answer(ACCOUNTS, [accountInfo({ name: 'Kept' })]);
    await loading;
    openApp();
    await startOffline(502);
    listen();
  }

  function listen(): void {
    TestBed.inject(Reconnect);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    returned = 0;
    TestBed.inject(Connectivity).returned.subscribe(() => returned++);
  }

  const check = () => {
    const checked = TestBed.inject(Reconnect).check();
    return settle().then(() => checked);
  };

  beforeEach(newDevice);
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
    removeDevice();
  });

  it('asks who is signed in, and lets the pages read again for the same user', async () => {
    await startWithoutFinTrack();
    const checked = TestBed.inject(Reconnect).check();
    await answerMe(A);
    expect(await checked).toBe(true);
    expect(online()).toBe(true);
    expect(returned).toBe(1);
    expect(navigate).not.toHaveBeenCalled();
    const loading = accounts().load();
    await answer(ACCOUNTS, [accountInfo({ name: 'New' })]);
    await loading;
    expect(accounts().list()?.[0]?.name).toBe('New');
  });

  it('empties everything and opens the sign-in when the session is over', async () => {
    await startWithoutFinTrack();
    await accounts().load();
    const checked = TestBed.inject(Reconnect).check();
    await settle();
    failWith(ME, 401, ErrorCode.UNAUTHENTICATED);
    await checked;
    expect(user()).toBeUndefined();
    expect(accounts().list()).toBeNull();
    expect(navigate).toHaveBeenCalledWith('/login');
    expect(TestBed.inject(ReloginService).open()).toBe(false);
    expect(await onDevice()).toBe('[[],[],[]]');
  });

  it('hands over to another user with nothing of the last one', async () => {
    await startWithoutFinTrack();
    await accounts().load();
    const checked = TestBed.inject(Reconnect).check();
    await answerMe(B);
    await checked;
    expect(user()).toBe('Ben');
    expect(accounts().list()).toBeNull();
    expect(navigate).toHaveBeenCalledWith('/');
    const kept = await onDevice();
    expect(kept).toContain('Ben');
    expect(kept).not.toContain('Ann');
    expect(kept).not.toContain('Kept');
  });

  it('sends no other request before it knows who is signed in', async () => {
    await startWithoutFinTrack();
    const goal = '/api/notifications';
    const { HttpClient } = await import('@angular/common/http');
    const seen: unknown[] = [];
    TestBed.inject(HttpClient)
      .get(goal)
      .subscribe({ next: (body) => seen.push(body), error: () => seen.push('silence') });
    await settleStore();
    http().expectNone(goal);
    await answerMe(A);
    await answer(goal, { items: [], unreadCount: 0 });
    expect(seen).toEqual([{ items: [], unreadCount: 0 }]);
  });

  it('keeps a session that began here for D02 when it has expired', async () => {
    openApp();
    await startSession({}, A);
    listen();
    const loading = accounts().load();
    await noAnswer(ACCOUNTS);
    await loading;
    expect(online()).toBe(false);
    const checked = TestBed.inject(Reconnect).check();
    await settle();
    failWith(ME, 401, ErrorCode.UNAUTHENTICATED);
    await checked;
    expect(user()).toBe('Ann');
    expect(online()).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('asks again from time to time, and not twice at once', async () => {
    openApp();
    await startSession({}, A);
    listen();
    vi.useFakeTimers();
    const loading = accounts().load();
    http().expectOne(ACCOUNTS).error(new ProgressEvent('error'));
    await vi.advanceTimersByTimeAsync(1_000);
    await loading;
    http().expectNone(ME);
    await vi.advanceTimersByTimeAsync(1_000);
    void TestBed.inject(Reconnect).check();
    http().expectOne(ME).flush('', { status: 502, statusText: 'x' });
    await vi.advanceTimersByTimeAsync(4_900);
    http().expectNone(ME);
    await vi.advanceTimersByTimeAsync(200);
    http().expectOne(ME).flush(A);
    await vi.advanceTimersByTimeAsync(0);
    expect(online()).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    http().expectNone(ME);
  });

  it('asks nobody without a network, and at once when it is back', async () => {
    await startWithoutFinTrack();
    const network = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    expect(await check()).toBe(false);
    http().expectNone(ME);
    network.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    expect(online()).toBe(false);
    await answerMe(A);
    expect(online()).toBe(true);
    network.mockRestore();
  });

  it('takes a silent server for one that cannot be reached, if there is something to show', async () => {
    await startWithoutFinTrack();
    openApp();
    const started = TestBed.inject(SessionService).start();
    const config = http().expectOne('/api/config');
    await new Promise((resolve) => setTimeout(resolve, NO_ANSWER_AFTER_MS + 500));
    await started;
    expect(config.cancelled).toBe(true);
    expect(user()).toBe('Ann');
  }, 15_000);
});
