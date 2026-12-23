import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared';
import { loadPages } from '../../../testing/load-pages';
import { withoutLoadingStates } from '../../../testing/loading-states';
import { expectBefore, keptByBrowser } from '../../../testing/mfa';
import {
  LEVEL_1,
  MemoryStorage,
  answerCsrf,
  button,
  click,
  failWith,
  field,
  fieldOf,
  http,
  me,
  openPage,
  pasteInto,
  provideTestApp,
  respond,
  settle,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { SessionService } from '../../core/auth/session.service';

const VERIFY = '/api/auth/mfa/verify';

describe('A06 enter code', () => {
  loadPages(routes, '', 'login', 'login/code', 'forgot-password');
  withoutLoadingStates();
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
    TestBed.configureTestingModule({
      providers: provideTestApp({ routes, languageStorage: storage, appearanceStorage: storage }),
    });
  });
  afterEach(() => http().verify());

  const url = () => TestBed.inject(Router).url;

  /** Signs in on A03 with the right password of an account with a second factor. */
  async function openCodePage() {
    const { harness, refresh } = await openPage('/login');
    const login = harness.routeNativeElement as HTMLElement;
    document.body.append(harness.fixture.nativeElement as HTMLElement);
    typeInto(login, 'email', 'user@example.com');
    typeInto(login, 'password', 'my password 123');
    click(login, 'Sign in');
    await respond(refresh, '/api/auth/login', (path) =>
      http().expectOne(path).flush({ status: 'mfaRequired' }),
    );
    await refresh();
    const root = () => harness.routeNativeElement as HTMLElement;
    const input = () => root().querySelector<HTMLInputElement>('input[name="code"]')!;
    /** Sends a code; the first request of the pending sign-in fetches a new CSRF token. */
    const send = async (code: string, answer: (path: string) => void, csrf = true) => {
      typeInto(root(), 'code', code);
      click(root(), 'Sign in');
      await respond(refresh, VERIFY, answer, csrf);
    };
    return { harness, refresh, root, input, send };
  }

  it('opens after the password with one field that has the focus', async () => {
    const { root, input } = await openCodePage();
    expect(url()).toBe('/login/code');
    expect(textOf(root().querySelector(LEVEL_1))).toBe('Enter code');
    expect(root().querySelectorAll('input')).toHaveLength(1);
    expect(input().inputMode).toBe('numeric');
    expect(input().autocomplete).toBe('one-time-code');
    expect(document.activeElement).toBe(input());
    expect(button(root(), 'Sign in')?.classList).toContain('pn-btn-filled');
    expect(button(root(), 'Use a recovery code')?.classList).toContain('pn-btn-plain');
  });

  it('signs in with the code and opens the start page', async () => {
    const { send, refresh } = await openCodePage();
    await send('123456', (path) => {
      const request = http().expectOne(path);
      expect(request.request.body).toEqual({ code: '123456' });
      request.flush({ status: 'signedIn' });
    });
    await answerCsrf('signed-in');
    http().expectOne('/api/auth/me').flush(me());
    await refresh();
    expect(url()).toBe('/');
  });

  it.each([
    ['a pasted “123 456” as six digits', '123 456', '123456'],
    ['a leading zero', '012 345', '012345'],
  ])('signs in with %s', async (_, pasted, sent) => {
    const { root, input, refresh } = await openCodePage();
    pasteInto(root(), 'code', pasted);
    await refresh();
    expect(input().value).toBe(sent);
    click(root(), 'Sign in');
    await respond(refresh, VERIFY, (path) => {
      const request = http().expectOne(path);
      expect(request.request.body).toEqual({ code: sent });
      request.flush({ status: 'signedIn' });
    });
    await answerCsrf('signed-in');
    http().expectOne('/api/auth/me').flush(me());
    await refresh();
    expect(url()).toBe('/');
  });

  it('never sends by itself, however many digits there are', async () => {
    const { root, refresh } = await openCodePage();
    typeInto(root(), 'code', '123456');
    await refresh();
    http().expectNone(VERIFY);
  });

  it('switches the same field to a recovery code and back, emptied and focused', async () => {
    const { root, input, refresh, send } = await openCodePage();
    typeInto(root(), 'code', '12');
    await refresh();
    click(root(), 'Use a recovery code');
    await refresh();
    expect(textOf(fieldOf(root(), 'code'))).toContain('Recovery code');
    expect(textOf(root())).toContain('Each one works once.');
    expect([input().inputMode, input().autocomplete, input().value]).toEqual(['text', 'off', '']);
    expect(document.activeElement).toBe(input());
    await send('ABCD-EFGH-JKMN-PQRS', (path) => {
      const request = http().expectOne(path);
      expect(request.request.body).toEqual({ code: 'ABCD-EFGH-JKMN-PQRS' });
      failWithInvalid(request);
    });
    click(root(), 'Use the authenticator app');
    await refresh();
    expect([input().inputMode, input().value]).toEqual(['numeric', '']);
    expect(fieldOf(root(), 'code').querySelector('[aria-invalid="true"]')).toBeNull();
  });

  const failWithInvalid = (request: ReturnType<ReturnType<typeof http>['expectOne']>) =>
    request.flush(
      {
        type: 'about:blank',
        title: 'Error',
        status: 400,
        code: ErrorCode.VALIDATION_FAILED,
        params: {},
        errors: { code: field('MFA_CODE_INVALID') },
      },
      { status: 400, statusText: 'Error' },
    );

  it('shows a wrong code at the field, which gets the focus back', async () => {
    const { root, input, send } = await openCodePage();
    await send('000000', (path) =>
      failWith(path, 400, ErrorCode.VALIDATION_FAILED, {
        errors: { code: field('MFA_CODE_INVALID') },
      }),
    );
    expect(textOf(fieldOf(root(), 'code'))).toContain('The code is wrong');
    expect(textOf(root().querySelector('ft-mfa-code-field [role="alert"]'))).toContain(
      'The code is wrong',
    );
    expect(document.activeElement).toBe(input());
    expect(url()).toBe('/login/code');
  });

  it('takes the error away on a new try and keeps the field usable while it is checked', async () => {
    const { root, input, refresh, send } = await openCodePage();
    await send('000000', (path) =>
      failWith(path, 400, ErrorCode.VALIDATION_FAILED, {
        errors: { code: field('MFA_CODE_INVALID') },
      }),
    );
    const invalid = () => fieldOf(root(), 'code').querySelector('[aria-invalid="true"]');
    expect(invalid()).not.toBeNull();
    typeInto(root(), 'code', '123456');
    click(root(), 'Sign in');
    await refresh();
    expect(invalid()).toBeNull();
    expect(input().disabled).toBe(false);
    // A second "Sign in" while the code is checked sends nothing.
    click(root(), 'Sign in');
    await settle();
    http().expectOne(VERIFY).flush({ status: 'signedIn' });
    await answerCsrf('signed-in');
    http().expectOne('/api/auth/me').flush(me());
    await refresh();
    expect(url()).toBe('/');
  });

  it('after a 429 says how long to wait and that a recovery code still works', async () => {
    const { root, refresh, send } = await openCodePage();
    const limited = (path: string) =>
      failWith(path, 429, ErrorCode.RATE_LIMITED, { headers: { 'Retry-After': '45' } });
    await send('000000', limited);
    const banner = () => textOf(root().querySelector('.pn-banner-warning'));
    expect(textOf(root().querySelector('.pn-banner-title'))).toBe('Too many attempts');
    expect(banner()).toContain('Try again in 45 seconds.');
    expect(banner()).toContain('A recovery code may still work.');
    expectBefore(root(), 'pn-banner', 'ft-mfa-code-field');
    // A warning is only polite in Pane, and the focus is in the field already.
    expect(textOf(root().querySelector('ft-mfa-limited [role="alert"]'))).toContain(
      'Too many attempts',
    );

    click(root(), 'Use a recovery code');
    await refresh();
    expect(root().querySelector('pn-banner')).toBeNull();
    await send('ABCD-EFGH-JKMN-PQRS', limited, false);
    expect(banner()).toContain('Try again in 45 seconds.');
    expect(banner()).not.toContain('A recovery code may still work.');
  });

  it('stays usable when the limit of the day is reached: hours, and the recovery code works', async () => {
    const { root, input, refresh, send } = await openCodePage();
    await send('000000', (path) =>
      failWith(path, 429, ErrorCode.RATE_LIMITED, { headers: { 'Retry-After': '17940' } }),
    );
    expect(textOf(root().querySelector('pn-banner'))).toContain('Try again in about 5 hours.');
    expect(input().disabled).toBe(false);
    expect(button(root(), 'Sign in')?.disabled).toBe(false);
    click(root(), 'Use a recovery code');
    await refresh();
    await send(
      'ABCD-EFGH-JKMN-PQRS',
      (path) => http().expectOne(path).flush({ status: 'signedIn' }),
      false,
    );
    await answerCsrf('signed-in');
    http().expectOne('/api/auth/me').flush(me());
    await refresh();
    expect(url()).toBe('/');
  });

  it('an expired sign-in leads back to the password and says why, once', async () => {
    const { harness, root, refresh, send } = await openCodePage();
    await send('123456', (path) => failWith(path, 403, ErrorCode.CSRF_INVALID));
    await answerCsrf('fresh');
    failWith(VERIFY, 401, ErrorCode.MFA_SIGN_IN_EXPIRED);
    await refresh();
    expect(url()).toBe('/login');
    expect(textOf(root().querySelector('.pn-banner-warning'))).toBe(
      'The sign-in has expired. Sign in again.',
    );
    const email = () => root().querySelector<HTMLInputElement>('input[name="email"]')?.value;
    expect(email()).toBe('user@example.com');
    // In memory only: not on the device, not in the address.
    expect(await keptByBrowser()).not.toContain('user@example.com');
    expect(storage.length).toBe(0);
    await harness.navigateByUrl('/forgot-password');
    await harness.navigateByUrl('/login');
    expect(root().querySelector('pn-banner')).toBeNull();
    expect(email()).toBe('');
  });

  it('stays with the error when the new session cannot be read', async () => {
    const { root, refresh, send } = await openCodePage();
    await send('123456', (path) => http().expectOne(path).flush({ status: 'signedIn' }));
    await answerCsrf('signed-in');
    http().expectOne('/api/auth/me').error(new ProgressEvent('error'));
    await refresh();
    expect(url()).toBe('/login/code');
    expect(textOf(root().querySelector('pn-banner'))).not.toBe('');

    // The code was right and is used up: only the session is read again.
    click(root(), 'Sign in');
    await answerCsrf('signed-in');
    http().expectNone(VERIFY);
    http().expectOne('/api/auth/me').flush(me());
    await refresh();
    expect(url()).toBe('/');
  });

  it.each([
    ['a code of the app', false],
    ['a recovery code', true],
  ])('announces the missing code every time "Sign in" is pressed: %s', async (_, recovery) => {
    const { root, input, refresh } = await openCodePage();
    if (recovery) {
      click(root(), 'Use a recovery code');
      await refresh();
    }
    const alert = root().querySelector('ft-mfa-code-field [role="alert"]')!;
    /** What a screen reader gets: the texts of the live region, one per task. */
    const announced: string[] = [];
    const observer = new MutationObserver(() => announced.push(textOf(alert)));
    observer.observe(alert, { childList: true, characterData: true, subtree: true });

    for (let press = 1; press <= 3; press++) {
      click(root(), 'Sign in');
      await vi.waitFor(() =>
        expect(announced.filter((text) => text === 'Enter the code.')).toHaveLength(press),
      );
      expect(document.activeElement).toBe(input());
    }
    observer.disconnect();
    // Emptied in between, otherwise nothing would be new to announce.
    expect(announced.filter((text) => text === '')).toHaveLength(2);
  });

  it('does not send an empty code, which would count as a wrong one', async () => {
    const { root, input, refresh } = await openCodePage();
    click(root(), 'Sign in');
    await refresh();
    http().expectNone('/api/auth/csrf');
    expect(textOf(fieldOf(root(), 'code'))).toContain('Enter the code.');
    expect(document.activeElement).toBe(input());
  });

  it('a right code that is answered after Back still signs in and opens the start page', async () => {
    const { root, refresh } = await openCodePage();
    typeInto(root(), 'code', '123456');
    click(root(), 'Sign in');
    await answerCsrf('pending');
    const verify = http().expectOne(VERIFY);
    root().querySelector<HTMLButtonElement>('button[aria-label="Back"]')!.click();
    await refresh();
    expect(url()).toBe('/login');
    verify.flush({ status: 'signedIn' });
    await answerCsrf('signed-in');
    http().expectOne('/api/auth/me').flush(me());
    await refresh();
    expect(url()).toBe('/');
  });

  it('an answer after Back changes nothing: no note for a later sign-in', async () => {
    const { harness, root, refresh } = await openCodePage();
    typeInto(root(), 'code', '123456');
    click(root(), 'Sign in');
    await answerCsrf('pending');
    const verify = http().expectOne(VERIFY);
    root().querySelector<HTMLButtonElement>('button[aria-label="Back"]')!.click();
    await refresh();
    await harness.navigateByUrl('/forgot-password');
    verify.flush(
      { type: 'about:blank', title: 'x', status: 401, code: 'MFA_SIGN_IN_EXPIRED', params: {} },
      { status: 401, statusText: 'Unauthorized' },
    );
    await refresh();
    expect(url()).toBe('/forgot-password');
    expect(TestBed.inject(SessionService).takeSignInNote()).toBeNull();
  });

  it('Back leads to the password and drops the pending sign-in', async () => {
    const { root, refresh } = await openCodePage();
    root().querySelector<HTMLButtonElement>('button[aria-label="Back"]')!.click();
    await refresh();
    expect(url()).toBe('/login');
    expect(TestBed.inject(SessionService).pendingStep()).toBeNull();
    expect(root().querySelector('pn-banner')).toBeNull();
    expect(root().querySelector<HTMLInputElement>('input[name="email"]')?.value).toBe('');
  });

  it('opened without a pending sign-in (a reload) it leads to A03', async () => {
    await openPage('/login/code');
    expect(url()).toBe('/login');
  });

  it('keeps the code in memory only', async () => {
    const { root, refresh } = await openCodePage();
    typeInto(root(), 'code', '987654');
    await refresh();
    await settle();
    expect(await keptByBrowser()).not.toContain('987654');
    expect(storage.length).toBe(0);
    expect(url()).toBe('/login/code');
  });
});
