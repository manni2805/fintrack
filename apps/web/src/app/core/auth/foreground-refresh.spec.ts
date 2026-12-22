import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { ErrorCode, type MeResponse } from '@fintrack/shared';
import { firstValueFrom } from 'rxjs';
import { loadPages } from '../../../testing/load-pages';
import {
  answerCsrf,
  failWith,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { CLOCK } from '../clock';
import { ForegroundRefresh } from './foreground-refresh';
import { ReloginService } from './relogin.service';
import { SessionService } from './session.service';

const ME = '/api/auth/me';
const MINUTE = 60_000;

describe('ForegroundRefresh', () => {
  loadPages(routes, '', 'settings');

  let now: number;
  let visibility: DocumentVisibilityState;

  beforeEach(() => {
    now = new Date(2026, 11, 15, 9).getTime();
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ routes }),
        { provide: CLOCK, useFactory: () => () => new Date(now) },
      ],
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  const session = () => TestBed.inject(SessionService);
  const show = async (state: DocumentVisibilityState = 'visible') => {
    visibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
  };
  /** The app is started, then comes back after the given time. */
  const comeBack = async (after = 10 * MINUTE, user: MeResponse | null = me()) => {
    await startSession({}, user);
    TestBed.inject(ForegroundRefresh);
    now += after;
    await show();
  };
  const viewer = (): MeResponse => {
    const user = me();
    return {
      ...user,
      activeMembership: user.activeMembership && { ...user.activeMembership, canEdit: false },
    };
  };
  const canEdit = () => session().me()?.activeMembership?.canEdit;

  it('reads the rights again when the app comes back to the foreground', async () => {
    await comeBack();
    http().expectOne(ME).flush(viewer());
    await settle();
    expect(canEdit()).toBe(false);
  });

  it('reads them at most once in five minutes', async () => {
    await comeBack(4 * MINUTE);
    http().expectNone(ME);
    now += MINUTE;
    await show();
    http().expectOne(ME).flush(me());
    now += 4 * MINUTE;
    await show();
    http().expectNone(ME);
    now += MINUTE;
    await show();
    http().expectOne(ME).flush(me());
  });

  it('reads nothing when the app goes to the background', async () => {
    await startSession({}, me());
    TestBed.inject(ForegroundRefresh);
    now += 10 * MINUTE;
    await show('hidden');
    http().expectNone(ME);
  });

  it('reads nothing while nobody is signed in', async () => {
    await comeBack(10 * MINUTE, null);
    http().expectNone(ME);
  });

  it('reads nothing offline, and catches up the next time', async () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await comeBack();
    http().expectNone(ME);
    onLine.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await show();
    http().expectOne(ME).flush(me());
  });

  it('changes nothing when reading fails', async () => {
    await comeBack();
    const before = session().me();
    http().expectOne(ME).error(new ProgressEvent('error'));
    await settle();
    expect(session().me()).toBe(before);
    expect(TestBed.inject(ReloginService).open()).toBe(false);
  });

  it('opens the re-login dialog on 401, and reads nothing while it is open', async () => {
    await comeBack();
    failWith(ME, 401, ErrorCode.UNAUTHENTICATED);
    await settle();
    expect(TestBed.inject(ReloginService).open()).toBe(true);
    now += 10 * MINUTE;
    await show();
    http().expectNone(ME);
    TestBed.inject(ReloginService).discard();
    await settle();
  });

  describe('with a write', () => {
    const save = () => {
      const saved = firstValueFrom(TestBed.inject(HttpClient).patch('/api/me', { name: 'New' }));
      return { saved };
    };

    it('reads nothing while it is running, and catches up the next time', async () => {
      await startSession({}, me());
      TestBed.inject(ForegroundRefresh);
      now += 10 * MINUTE;
      const { saved } = save();
      await show();
      http().expectNone(ME);
      await answerCsrf();
      await show();
      http().expectNone(ME);
      http().expectOne('/api/me').flush({});
      await saved;
      await show();
      http().expectOne(ME).flush(me());
    });

    it('drops an answer that a write has overtaken', async () => {
      await comeBack();
      const read = http().expectOne(ME);
      const { saved } = save();
      await answerCsrf();
      http().expectOne('/api/me').flush({});
      await saved;
      read.flush(viewer());
      await settle();
      expect(canEdit()).toBe(true);
    });

    it('does not sign in again when the user signed out meanwhile', async () => {
      await comeBack();
      const read = http().expectOne(ME);
      const out = session().signOut();
      await answerCsrf();
      http().expectOne('/api/auth/logout').flush(null);
      await out;
      expect(read.cancelled).toBe(true);
      await settle();
      expect(session().user()).toBeNull();
    });
  });

  it('opens the start page when another user signed in in another tab', async () => {
    const harness = await RouterTestingHarness.create();
    const opened = harness.navigateByUrl('/settings');
    await startSession({}, me());
    await opened;
    const ended = vi.fn();
    session().ended.subscribe(ended);
    TestBed.inject(ForegroundRefresh);
    now += 10 * MINUTE;
    await show();
    http()
      .expectOne(ME)
      .flush(me({ id: '99999999-9999-4999-8999-999999999999' }));
    await settle();
    expect(ended).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/'));
  });
});
