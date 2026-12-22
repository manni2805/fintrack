import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { ErrorCode } from '@fintrack/shared';
import { firstValueFrom } from 'rxjs';
import {
  answerCsrf,
  failWith,
  field,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { ReloginService } from '../../core/auth/relogin.service';
import { SessionService } from '../../core/auth/session.service';
import { OfflineCache } from '../../core/offline/offline-cache';
import { PushBrowser } from '../../core/push/push-browser';
import { StepFailure } from '../mfa/step-errors';
import { AccountDeletion } from './account-deletion';

const URL = '/api/auth/account/deletion';
const BODY = { currentPassword: 'my password 123' };
const OTHER = me({ id: '33333333-3333-4333-8333-333333333333', email: 'other@example.com' });

describe('deleting the account (B26)', () => {
  let harness: RouterTestingHarness;
  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideTestApp({ routes }) });
    harness = await RouterTestingHarness.create();
    await startSession({}, me({}, 'en'));
  });
  afterEach(() => http().verify());

  const session = () => TestBed.inject(SessionService);
  const relogin = () => TestBed.inject(ReloginService);
  /** The text of A03, once its chunk is loaded. */
  const signInPage = () =>
    vi.waitFor(() => {
      harness.detectChanges();
      const text = textOf(harness.routeNativeElement);
      expect(text).toContain('Forgot password?');
      return text;
    });

  /** Starts a deletion; `outcome()` is what came of it so far. */
  function start(csrf: 'asks for a token' | 'has a token' = 'asks for a token') {
    let result: unknown = 'pending';
    TestBed.inject(AccountDeletion)
      .delete(BODY)
      .then(
        () => (result = 'done'),
        (error: unknown) => (result = error),
      );
    const ready = csrf === 'asks for a token' ? answerCsrf() : settle();
    return { ready, outcome: () => result };
  }

  const succeed = () =>
    http().expectOne(URL).flush(null, { status: 204, statusText: 'No Content' });
  const loseAnswer = () => http().expectOne(URL).error(new ProgressEvent('error'));
  const signInAgain = async (user = me({}, 'en')) => {
    const signedIn = relogin().signIn('some password');
    await settle();
    http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
    await answerCsrf('new');
    http().expectOne('/api/auth/me').flush(user);
    await signedIn;
    await settle();
  };

  it('ends Web Push in this browser once the account is gone (ADR 0031)', async () => {
    const release = vi.spyOn(TestBed.inject(PushBrowser), 'release');
    const { ready, outcome } = start();
    await ready;
    expect(release).not.toHaveBeenCalled();
    succeed();
    await signInPage();
    expect(outcome()).toBe('done');
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('empties what the device keeps before the request, in case the app is closed meanwhile', async () => {
    const cleared = vi.spyOn(TestBed.inject(OfflineCache), 'clear');
    const { ready } = start();
    await ready;
    const request = http().expectOne(URL);
    expect(cleared).toHaveBeenCalled();
    request.flush(null, { status: 204, statusText: 'No Content' });
    await settle();
  });

  it('ends the session here without another request and says so on the sign-in page', async () => {
    const cleared = vi.spyOn(TestBed.inject(OfflineCache), 'clear');
    const ended = vi.fn();
    session().ended.subscribe(ended);
    const { ready, outcome } = start();
    await ready;
    const request = http().expectOne({ method: 'POST', url: URL });
    expect(request.request.body).toEqual(BODY);
    request.flush(null, { status: 204, statusText: 'No Content' });
    expect(await signInPage()).toContain('Your user account is deleted.');
    expect(outcome()).toBe('done');
    expect(TestBed.inject(Router).url).toBe('/login');
    expect(session().user()).toBeNull();
    expect(cleared).toHaveBeenCalled();
    expect(ended).toHaveBeenCalled();
  });

  it('closes D02 that a read has opened for the deleted account, and drops the read', async () => {
    const { ready } = start();
    await ready;
    const read = firstValueFrom(TestBed.inject(HttpClient).get('/api/me/sessions'));
    read.catch(() => undefined);
    failWith('/api/me/sessions', 401, ErrorCode.UNAUTHENTICATED);
    await settle();
    expect(relogin().open()).toBe(true);
    succeed();
    expect(await signInPage()).toContain('Your user account is deleted.');
    expect(relogin().open()).toBe(false);
    await expect(read).rejects.toMatchObject({ status: 401 });
  });

  it('passes a refusal on and changes nothing', async () => {
    const { ready, outcome } = start();
    await ready;
    const errors = { currentPassword: field('CURRENT_PASSWORD_INCORRECT') };
    failWith(URL, 400, ErrorCode.VALIDATION_FAILED, { errors });
    await settle();
    expect(outcome()).toMatchObject({ status: 400 });
    expect(session().user()).not.toBeNull();
  });

  it('has sent nothing without a connection for the token', async () => {
    const { outcome } = start('has a token');
    await settle();
    http().expectOne('/api/auth/csrf').error(new ProgressEvent('error'));
    await settle();
    expect(outcome()).toMatchObject({ status: 0 });
    http().expectNone('/api/auth/me');
  });

  describe('a lost answer', () => {
    it.each([
      ['no answer at all', loseAnswer],
      [
        'the error page of a proxy',
        () => http().expectOne(URL).flush('<html>', { status: 504, statusText: 'Gateway Timeout' }),
      ],
    ])('%s: the session is gone, so the account probably is too', async (_, lose) => {
      const { ready, outcome } = start();
      await ready;
      lose();
      await settle();
      failWith('/api/auth/me', 401, ErrorCode.UNAUTHENTICATED);
      expect(await signInPage()).toContain('Your user account has probably been deleted.');
      expect(outcome()).toBe('done');
      expect(relogin().open()).toBe(false);
      expect(session().user()).toBeNull();
    });

    it('still signed in: not deleted yet, and only the user tries again', async () => {
      const first = start();
      await first.ready;
      loseAnswer();
      await settle();
      http().expectOne('/api/auth/me').flush(me());
      await settle();
      expect(first.outcome()).toBeInstanceOf(StepFailure);
      expect(first.outcome()).toMatchObject({ text: { key: 'profile.deletion.notYet' } });
      http().expectNone(URL);

      // The first request may have arrived meanwhile, so the next try asks before it sends.
      const second = start('has a token');
      await second.ready;
      http().expectOne('/api/auth/me').flush(me());
      await settle();
      succeed();
      expect(await signInPage()).toContain('Your user account is deleted.');
    });

    it('no connection: says that the account may be gone, and finds out with the next try', async () => {
      const first = start();
      await first.ready;
      loseAnswer();
      await settle();
      http().expectOne('/api/auth/me').error(new ProgressEvent('error'));
      await settle();
      expect(first.outcome()).toMatchObject({ text: { key: 'profile.deletion.unanswered' } });
      expect(session().user()).not.toBeNull();

      const second = start('has a token');
      await second.ready;
      failWith('/api/auth/me', 401, ErrorCode.UNAUTHENTICATED);
      expect(await signInPage()).toContain('Your user account has probably been deleted.');
      http().expectNone(URL);
    });

    it('the first request arrives between the question and the second try: no D02', async () => {
      const first = start();
      await first.ready;
      loseAnswer();
      await settle();
      http().expectOne('/api/auth/me').flush(me());
      await settle();
      const second = start('has a token');
      await second.ready;
      http().expectOne('/api/auth/me').flush(me());
      await settle();
      failWith(URL, 401, ErrorCode.UNAUTHENTICATED);
      expect(await signInPage()).toContain('Your user account has probably been deleted.');
      expect(relogin().open()).toBe(false);
    });

    it('somebody else is signed in by now: takes over without a second request', async () => {
      const { ready, outcome } = start();
      await ready;
      loseAnswer();
      await settle();
      http().expectOne('/api/auth/me').flush(OTHER);
      await settle();
      http().expectOne('/api/auth/me').flush(OTHER);
      await vi.waitFor(() => expect(outcome()).toBe('done'), { timeout: 4_000 });
      expect(session().user()?.email).toBe('other@example.com');
      http().expectNone(URL);
    });
  });

  describe('an expired session (E5)', () => {
    async function expire() {
      const { ready, outcome } = start();
      await ready;
      failWith(URL, 401, ErrorCode.UNAUTHENTICATED);
      await settle();
      expect(relogin().email()).toBe('user@example.com');
      return outcome;
    }

    it('the same user signs in again: the deletion is not sent again, only by the user', async () => {
      const outcome = await expire();
      await signInAgain();
      http().expectNone(URL);
      expect(outcome()).toBeInstanceOf(StepFailure);
      expect(outcome()).toMatchObject({
        text: { key: 'profile.deletion.signedInAgain' },
        codeUsed: true,
      });
      expect(TestBed.inject(Router).url).not.toBe('/login');

      const second = start('has a token');
      await second.ready;
      const request = http().expectOne(URL);
      expect(request.request.headers.get('X-CSRF-Token')).toBe('new');
      request.flush(null, { status: 204, statusText: 'No Content' });
      expect(await signInPage()).toContain('Your user account is deleted.');
    });

    it('somebody else signs in: their account is never deleted', async () => {
      const outcome = await expire();
      await signInAgain(OTHER);
      http().expectNone(URL);
      expect(outcome()).toMatchObject({ status: 401 });
      expect(session().user()?.email).toBe('other@example.com');
    });

    it('somebody else signed in in another tab: nothing is sent with their session', async () => {
      const { ready, outcome } = start();
      await ready;
      failWith(URL, 403, ErrorCode.CSRF_INVALID);
      await settle();
      http().expectOne('/api/auth/me').flush(OTHER);
      await settle();
      http().expectNone(URL);
      expect(outcome()).toMatchObject({ status: 403 });
      expect(session().user()?.email).toBe('other@example.com');
    });

    it('discarded: nothing is sent and A03 does not speak of a deleted account', async () => {
      const outcome = await expire();
      relogin().discard();
      expect(await signInPage()).not.toContain('deleted');
      expect(outcome()).toMatchObject({ status: 401 });
      http().expectNone(URL);
    });
  });
});
