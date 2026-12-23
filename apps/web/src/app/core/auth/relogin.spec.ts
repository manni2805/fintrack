import { HttpClient, HttpContext } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { ErrorCode } from '@fintrack/shared';
import { firstValueFrom } from 'rxjs';
import {
  answerCsrf,
  failWith,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
} from '../../../testing/test-app';
import { loadPages } from '../../../testing/load-pages';
import { routes } from '../../app.routes';
import { ApiError, SessionOverError } from '../api/api-error';
import { NO_REPLAY } from '../api/skip-relogin';
import { OfflineCache } from '../offline/offline-cache';
import { ReloginService } from './relogin.service';
import { SessionService } from './session.service';

describe('ReloginService (E5)', () => {
  loadPages(routes, 'login');

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideTestApp({ routes }) });
  });
  afterEach(() => http().verify());

  const relogin = () => TestBed.inject(ReloginService);
  const session = () => TestBed.inject(SessionService);

  /** A signed-in user sends a PATCH that answers 401: the dialog opens. */
  async function expire(context?: HttpContext): Promise<{ save: Promise<unknown> }> {
    await startSession({}, me());
    const save = firstValueFrom(
      TestBed.inject(HttpClient).patch('/api/me', { name: 'Typed name' }, { context }),
    );
    await answerCsrf('old');
    failWith('/api/me', 401, ErrorCode.UNAUTHENTICATED);
    // Marked as handled: some tests assert the rejection only after further awaits.
    save.catch(() => undefined);
    await settle();
    // Wrapped: an async function would wait for a returned promise.
    return { save };
  }

  it('opens the dialog with the e-mail of the expired session', async () => {
    const { save } = await expire();
    expect(relogin().email()).toBe('user@example.com');
    relogin().discard();
    await expect(save).rejects.toBeInstanceOf(ApiError);
  });

  it('sends the original request again after the same user signed in', async () => {
    const { save } = await expire();
    const signedIn = relogin().signIn('my password 123');
    await settle();
    const login = http().expectOne('/api/auth/login');
    expect(login.request.body).toEqual({ email: 'user@example.com', password: 'my password 123' });
    login.flush({ status: 'signedIn' });
    await answerCsrf('new');
    http().expectOne('/api/auth/me').flush(me());
    await signedIn;
    await settle();

    const replay = http().expectOne('/api/me');
    expect(replay.request.body).toEqual({ name: 'Typed name' });
    expect(replay.request.headers.get('X-CSRF-Token')).toBe('new');
    replay.flush(me({ name: 'Typed name' }).user);
    await expect(save).resolves.toMatchObject({ name: 'Typed name' });
    expect(relogin().email()).toBeNull();
  });

  it('does not send a request again that must not be repeated; the user is signed in again', async () => {
    const { save } = await expire(new HttpContext().set(NO_REPLAY, true));
    expect(relogin().email()).toBe('user@example.com');
    const signedIn = relogin().signIn('my password 123');
    await settle();
    http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
    await answerCsrf('new');
    http().expectOne('/api/auth/me').flush(me());
    await signedIn;
    await settle();
    http().expectNone('/api/me');
    await expect(save).rejects.toMatchObject({ status: 401 });
    await expect(save).rejects.not.toBeInstanceOf(SessionOverError);
    expect(relogin().email()).toBeNull();
    expect(session().user()).not.toBeNull();
  });

  it('keeps the dialog open after a wrong password', async () => {
    const { save } = await expire();
    const signedIn = relogin().signIn('wrong password');
    await settle();
    failWith('/api/auth/login', 401, ErrorCode.INVALID_CREDENTIALS);
    await expect(signedIn).rejects.toMatchObject({ code: ErrorCode.INVALID_CREDENTIALS });
    expect(relogin().email()).toBe('user@example.com');
    relogin().discard();
    await expect(save).rejects.toBeInstanceOf(ApiError);
  });

  it('discards the input when a different user signs in, clears the caches and opens the start page', async () => {
    const harness = await RouterTestingHarness.create();
    const { save } = await expire();
    await harness.navigateByUrl('/profile');
    const clear = vi.spyOn(TestBed.inject(OfflineCache), 'clear');
    const ended = vi.fn();
    session().ended.subscribe(ended);

    const signedIn = relogin().signIn('other password');
    await settle();
    http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
    await answerCsrf('other');
    http()
      .expectOne('/api/auth/me')
      .flush(me({ id: '33333333-3333-4333-8333-333333333333', email: 'other@example.com' }));
    await signedIn;
    await settle();
    // What the profile page was reading for the previous user.
    const reads = [...http().match('/api/me/sessions'), ...http().match('/api/me/mfa')];
    expect(reads.map((read) => read.cancelled)).toEqual([true, true]);

    await expect(save).rejects.toBeInstanceOf(SessionOverError);
    http().expectNone('/api/me');
    expect(clear).toHaveBeenCalled();
    expect(ended).toHaveBeenCalled();
    expect(session().user()?.email).toBe('other@example.com');
    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('Discard drops the request, ends the session locally and opens sign-in', async () => {
    await RouterTestingHarness.create();
    const { save } = await expire();
    relogin().discard();
    await expect(save).rejects.toMatchObject({ status: 401, code: ErrorCode.UNAUTHENTICATED });
    await expect(save).rejects.toBeInstanceOf(SessionOverError);
    await settle();
    expect(session().user()).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/login');
  });

  it('shows no dialog for a 401 while nobody is signed in', async () => {
    await startSession({}, null);
    const save = firstValueFrom(TestBed.inject(HttpClient).patch('/api/me', {}));
    await answerCsrf();
    failWith('/api/me', 401, ErrorCode.UNAUTHENTICATED);
    await expect(save).rejects.toMatchObject({ status: 401 });
    await expect(save).rejects.not.toBeInstanceOf(SessionOverError);
    expect(relogin().email()).toBeNull();
  });

  it('opens no dialog when nobody is signed in at start-up or a sign-in fails', async () => {
    await startSession({}, null);
    const signedIn = session().signIn('user@example.com', 'wrong password!');
    await answerCsrf();
    failWith('/api/auth/login', 401, ErrorCode.INVALID_CREDENTIALS);
    await expect(signedIn).rejects.toMatchObject({ code: ErrorCode.INVALID_CREDENTIALS });
    expect(relogin().email()).toBeNull();
  });

  it('opens no dialog for a sign-out whose session had already expired', async () => {
    await startSession({}, me());
    const out = session().signOut();
    await answerCsrf();
    failWith('/api/auth/logout', 401, ErrorCode.UNAUTHENTICATED);
    await out;
    expect(relogin().email()).toBeNull();
  });

  describe('403 CSRF_INVALID of a signed-in user (a user change in another tab)', () => {
    const OTHER_USER = '22222222-2222-4222-8222-222222222222';

    async function failCsrf(): Promise<{ save: Promise<unknown> }> {
      await startSession({}, me());
      const save = firstValueFrom(
        TestBed.inject(HttpClient).patch('/api/me', { name: 'Typed name' }),
      );
      save.catch(() => undefined);
      await answerCsrf('old');
      failWith('/api/me', 403, ErrorCode.CSRF_INVALID);
      await settle();
      return { save };
    }

    it('sends the request again when the cookie still belongs to the same user', async () => {
      const { save } = await failCsrf();
      http().expectOne('/api/auth/me').flush(me());
      await answerCsrf('fresh');
      const retry = http().expectOne({ method: 'PATCH', url: '/api/me' });
      expect(retry.request.headers.get('X-CSRF-Token')).toBe('fresh');
      retry.flush(me({ name: 'Typed name' }).user);
      await expect(save).resolves.toMatchObject({ name: 'Typed name' });
    });

    it('never sends the input into the account of a different user', async () => {
      await RouterTestingHarness.create();
      const { save } = await failCsrf();
      const clear = vi.spyOn(TestBed.inject(OfflineCache), 'clear');
      const ended = vi.fn();
      session().ended.subscribe(ended);
      http()
        .expectOne('/api/auth/me')
        .flush(me({ id: OTHER_USER, email: 'other@example.com' }));
      await expect(save).rejects.toMatchObject({ status: 403, code: ErrorCode.CSRF_INVALID });
      await expect(save).rejects.toBeInstanceOf(SessionOverError);
      await settle();
      http().expectNone({ method: 'PATCH', url: '/api/me' });
      expect(session().user()?.id).toBe(OTHER_USER);
      expect(clear).toHaveBeenCalled();
      expect(ended).toHaveBeenCalledOnce();
      expect(TestBed.inject(Router).url).toBe('/');
    });

    it('sends it again when the session is gone, so D02 opens for the same user', async () => {
      const { save } = await failCsrf();
      failWith('/api/auth/me', 401, ErrorCode.UNAUTHENTICATED);
      await answerCsrf('pre-session');
      failWith({ method: 'PATCH', url: '/api/me' }, 401, ErrorCode.UNAUTHENTICATED);
      await settle();
      expect(relogin().email()).toBe('user@example.com');
      relogin().discard();
      await expect(save).rejects.toMatchObject({ status: 401 });
    });
  });
});
