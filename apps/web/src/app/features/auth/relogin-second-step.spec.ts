import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared';
import { firstValueFrom } from 'rxjs';
import { App } from '../../app';
import { routes } from '../../app.routes';
import { SessionService } from '../../core/auth/session.service';
import { OfflineCache } from '../../core/offline/offline-cache';
import { expectBefore, expectLabelsToWrap } from '../../../testing/mfa';
import {
  answerCsrf,
  button,
  click,
  failWith,
  field,
  fieldOf,
  http,
  me,
  pasteInto,
  provideTestApp,
  settle,
  startSession,
  textOf,
  typeInto,
} from '../../../testing/test-app';

const VERIFY = '/api/auth/mfa/verify';

describe('D02 with a second factor', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
  afterEach(() => http().verify());

  /** A save answers 401, D02 opens, and the password is right: the answer is `status`. */
  async function expireAndSignIn(status: string) {
    await startSession({}, me({}, 'en'));
    const fixture = TestBed.createComponent(App);
    document.body.append(fixture.nativeElement as HTMLElement);
    const refresh = async () => {
      await settle();
      fixture.detectChanges();
      await fixture.whenStable();
      await settle();
    };
    const save = firstValueFrom(
      TestBed.inject(HttpClient).patch('/api/me', { name: 'Typed name' }),
    );
    save.catch(() => undefined);
    await answerCsrf('old');
    failWith('/api/me', 401, ErrorCode.UNAUTHENTICATED);
    await refresh();
    const dialog = () => document.body.querySelector<HTMLElement>('.pn-dialog')!;
    /** The step is loaded on demand: waits until it is there and has the focus. */
    const codeStep = () =>
      vi.waitFor(async () => {
        await refresh();
        expect(document.activeElement).toBe(dialog().querySelector('input[name="code"]'));
      });
    typeInto(dialog(), 'password', 'my password 123');
    click(dialog(), 'Sign in');
    await settle();
    if (status === 'deactivated') {
      failWith('/api/auth/login', 403, ErrorCode.ACCOUNT_DEACTIVATED);
    } else http().expectOne('/api/auth/login').flush({ status });
    await refresh();
    if (status === 'mfaRequired') await codeStep();
    const send = async (code: string) => {
      typeInto(dialog(), 'code', code);
      click(dialog(), 'Sign in');
      await settle();
    };
    return { save: () => save, dialog, refresh, send, codeStep };
  }

  it('asks for the code in the same dialog, with the focus in the field', async () => {
    const { dialog } = await expireAndSignIn('mfaRequired');
    expect(textOf(dialog())).toContain('Please sign in again');
    expect(textOf(dialog())).toContain('Enter the code your authenticator app shows');
    expect([...dialog().querySelectorAll('input')].map((input) => input.name)).toEqual(['code']);
    expect(document.activeElement).toBe(dialog().querySelector('input'));
    // Nothing is sent again before the right code.
    http().expectNone('/api/me');
    http().expectNone('/api/auth/me');
  });

  it('wraps the label of a button instead of cutting it', async () => {
    const { dialog } = await expireAndSignIn('mfaRequired');
    expectLabelsToWrap(dialog());
  });

  it('sends the waiting request again after the right code', async () => {
    const { save, dialog, refresh, send } = await expireAndSignIn('mfaRequired');
    await send('123456');
    await answerCsrf('pending');
    const verify = http().expectOne(VERIFY);
    expect(verify.request.body).toEqual({ code: '123456' });
    verify.flush({ status: 'signedIn' });
    await answerCsrf('new');
    await refresh();
    // Still the code step until the session is read.
    expect(dialog().querySelector('input[name="password"]')).toBeNull();
    http().expectOne('/api/auth/me').flush(me({}, 'en'));
    await settle();
    const replay = http().expectOne({ method: 'PATCH', url: '/api/me' });
    expect(replay.request.body).toEqual({ name: 'Typed name' });
    expect(replay.request.headers.get('X-CSRF-Token')).toBe('new');
    replay.flush(me({ name: 'Typed name' }).user);
    await expect(save()).resolves.toMatchObject({ name: 'Typed name' });
    await refresh();
    expect(dialog()?.closest('.pn-layer-in') ?? null).toBeNull();
  });

  it.each([
    ['a pasted “123 456” as six digits', '123 456', '123456'],
    ['a leading zero', '012 345', '012345'],
  ])('signs in with %s', async (_, pasted, sent) => {
    const { dialog, refresh } = await expireAndSignIn('mfaRequired');
    pasteInto(dialog(), 'code', pasted);
    await refresh();
    expect(dialog().querySelector<HTMLInputElement>('input[name="code"]')!.value).toBe(sent);
    click(dialog(), 'Sign in');
    await settle();
    await answerCsrf('pending');
    const verify = http().expectOne(VERIFY);
    expect(verify.request.body).toEqual({ code: sent });
    verify.flush({ status: 'signedIn' });
    await answerCsrf('new');
    http().expectOne('/api/auth/me').flush(me());
    await settle();
    http().expectOne({ method: 'PATCH', url: '/api/me' }).flush(me().user);
  });

  it('takes a recovery code in the same field', async () => {
    const { dialog, refresh, send } = await expireAndSignIn('mfaRequired');
    click(dialog(), 'Use a recovery code');
    await refresh();
    expect(textOf(fieldOf(dialog(), 'code'))).toContain('Recovery code');
    expect(document.activeElement).toBe(dialog().querySelector('input'));
    await send('ABCD-EFGH-JKMN-PQRS');
    await answerCsrf('pending');
    const verify = http().expectOne(VERIFY);
    expect(verify.request.body).toEqual({ code: 'ABCD-EFGH-JKMN-PQRS' });
    verify.flush({ status: 'signedIn' });
    await answerCsrf('new');
    http().expectOne('/api/auth/me').flush(me());
    await settle();
    http().expectOne({ method: 'PATCH', url: '/api/me' }).flush(me().user);
  });

  it('shows a wrong code at the field and the waiting time of a 429', async () => {
    const { dialog, refresh, send } = await expireAndSignIn('mfaRequired');
    await send('000000');
    await answerCsrf('pending');
    failWith(VERIFY, 400, ErrorCode.VALIDATION_FAILED, {
      errors: { code: field('MFA_CODE_INVALID') },
    });
    await refresh();
    expect(textOf(fieldOf(dialog(), 'code'))).toContain('The code is wrong');

    await send('000000');
    failWith(VERIFY, 429, ErrorCode.RATE_LIMITED, { headers: { 'Retry-After': '45' } });
    await refresh();
    expect(textOf(dialog().querySelector('.pn-banner-warning'))).toContain('Too many attempts');
    expect(textOf(dialog().querySelector('pn-banner'))).toContain('Try again in 45 seconds.');
    expectBefore(dialog(), 'pn-banner', 'ft-mfa-code-field');
    expect(textOf(dialog().querySelector('pn-banner'))).toContain(
      'A recovery code may still work.',
    );
  });

  it('returns to the password when the sign-in expired; the input is still kept', async () => {
    const { dialog, refresh, send, codeStep } = await expireAndSignIn('mfaRequired');
    await send('123456');
    await answerCsrf('pending');
    failWith(VERIFY, 403, ErrorCode.CSRF_INVALID);
    await settle();
    failWith('/api/auth/me', 401, ErrorCode.UNAUTHENTICATED);
    await answerCsrf('fresh');
    failWith(VERIFY, 401, ErrorCode.MFA_SIGN_IN_EXPIRED);
    await refresh();
    const password = dialog().querySelector<HTMLInputElement>('input[name="password"]')!;
    expect(password.value).toBe('');
    expect(document.activeElement).toBe(password);
    expect(textOf(dialog().querySelector('pn-banner'))).toContain('The sign-in has expired.');
    // The note is for A03 only and must not wait there for the next sign-in.
    expect(TestBed.inject(SessionService).takeSignInNote()).toBeNull();

    typeInto(dialog(), 'password', 'my password 123');
    click(dialog(), 'Sign in');
    await settle();
    await answerCsrf('pre-session');
    http().expectOne('/api/auth/login').flush({ status: 'mfaRequired' });
    await codeStep();
    expect(dialog().querySelector<HTMLInputElement>('input[name="code"]')!.value).toBe('');
    await send('654321');
    await answerCsrf('pending');
    http().expectOne(VERIFY).flush({ status: 'signedIn' });
    await answerCsrf('new');
    http().expectOne('/api/auth/me').flush(me());
    await settle();
    http().expectOne({ method: 'PATCH', url: '/api/me' }).flush(me().user);
  });

  it('sends the code once with Enter: the step is part of the dialog form', async () => {
    const { dialog } = await expireAndSignIn('mfaRequired');
    const form = dialog().querySelector('form');
    const code = dialog().querySelector<HTMLInputElement>('input[name="code"]')!;
    expect(form?.contains(code)).toBe(true);
    typeInto(dialog(), 'code', '123456');
    code.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await answerCsrf('pending');
    http().expectOne(VERIFY).flush({ status: 'signedIn' });
    await answerCsrf('new');
    http().expectOne('/api/auth/me').flush(me());
    await settle();
    http().expectOne({ method: 'PATCH', url: '/api/me' }).flush(me().user);
  });

  it('Discard input in the second step ends the session here and drops the code', async () => {
    const { save, dialog, refresh } = await expireAndSignIn('mfaRequired');
    typeInto(dialog(), 'code', '123456');
    click(dialog(), 'Discard input');
    await expect(save()).rejects.toMatchObject({ status: 401 });
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/login');
    expect(TestBed.inject(SessionService).user()).toBeNull();
    expect(TestBed.inject(SessionService).pendingStep()).toBeNull();
  });

  it('cannot discard the input while the code is checked', async () => {
    const { save, dialog, refresh, send } = await expireAndSignIn('mfaRequired');
    await send('000000');
    await answerCsrf('pending');
    click(dialog(), 'Discard input');
    expect(TestBed.inject(SessionService).user()).not.toBeNull();
    failWith(VERIFY, 400, ErrorCode.VALIDATION_FAILED, {
      errors: { code: field('MFA_CODE_INVALID') },
    });
    await refresh();
    click(dialog(), 'Discard input');
    await expect(save()).rejects.toMatchObject({ status: 401 });
  });

  it('an account deactivated meanwhile: ends the session here and A03 explains it', async () => {
    const cleared = vi.spyOn(TestBed.inject(OfflineCache), 'clear');
    const ended = vi.fn();
    TestBed.inject(SessionService).ended.subscribe(ended);
    const { save, refresh } = await expireAndSignIn('deactivated');
    await expect(save()).rejects.toMatchObject({ status: 401 });
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/login');
    expect(TestBed.inject(SessionService).user()).toBeNull();
    expect(ended).toHaveBeenCalledOnce();
    expect(cleared).toHaveBeenCalled();
    http().expectNone('/api/me');
    expect(document.body.querySelector('.ft-relogin')).toBeNull();
    const page = document.body.querySelector<HTMLElement>('ft-sign-in-page')!;
    expect(textOf(page.querySelector('pn-banner'))).toBe(
      'This user account is deactivated. Contact the administrator of this FinTrack.',
    );
  });

  it('a second factor required meanwhile: ends the session here and A03 explains it', async () => {
    const { save, refresh } = await expireAndSignIn('mfaEnrolmentRequired');
    await expect(save()).rejects.toMatchObject({ status: 401 });
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/login');
    expect(TestBed.inject(SessionService).user()).toBeNull();
    expect(TestBed.inject(SessionService).pendingStep()).toBeNull();
    const page = document.body.querySelector<HTMLElement>('ft-sign-in-page')!;
    expect(textOf(page.querySelector('pn-banner'))).toContain(
      'This FinTrack now requires two-factor sign-in.',
    );
    expect(button(page, 'Sign in')).toBeDefined();
  });
});
