import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared';
import { ENROLMENT, RECOVERY_CODES, keptByBrowser } from '../../../testing/mfa';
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
  provideTestApp,
  respond,
  settle,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { SessionService } from '../../core/auth/session.service';

const ENROL = '/api/auth/mfa/enrolment';
const CONFIRM = '/api/auth/mfa/enrolment/confirm';

describe('A07 set up the required second factor', () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
    TestBed.configureTestingModule({
      providers: provideTestApp({ routes, languageStorage: storage, appearanceStorage: storage }),
    });
  });
  afterEach(() => {
    http().verify();
    document.body.querySelectorAll('pn-dialog-host').forEach((dialog) => dialog.remove());
  });

  const url = () => TestBed.inject(Router).url;

  /** Signs in on A03 to an instance that requires a second factor the account does not have. */
  async function signIn() {
    const { harness, refresh } = await openPage('/login');
    const login = harness.routeNativeElement as HTMLElement;
    document.body.append(harness.fixture.nativeElement as HTMLElement);
    typeInto(login, 'email', 'user@example.com');
    typeInto(login, 'password', 'my password 123');
    click(login, 'Sign in');
    await respond(refresh, '/api/auth/login', (path) =>
      http().expectOne(path).flush({ status: 'mfaEnrolmentRequired' }),
    );
    await answerCsrf('pending');
    const root = () => harness.routeNativeElement as HTMLElement;
    return { harness, refresh, root };
  }

  async function openWithKey() {
    const page = await signIn();
    http().expectOne({ method: 'POST', url: ENROL }).flush(ENROLMENT);
    await page.refresh();
    await page.refresh();
    return page;
  }

  async function openWithCodes() {
    const page = await openWithKey();
    typeInto(page.root(), 'code', '123456');
    click(page.root(), 'Turn on');
    await settle();
    const request = http().expectOne(CONFIRM);
    expect(request.request.body).toEqual({ code: '123456' });
    request.flush({ status: 'signedIn', recoveryCodes: RECOVERY_CODES });
    await answerCsrf('signed-in');
    return page;
  }

  const answerUser = async (refresh: () => Promise<void>) => {
    http().expectOne('/api/auth/me').flush(me());
    await refresh();
  };

  it('says that this FinTrack requires it and shows QR code and key', async () => {
    const { root } = await openWithKey();
    expect(url()).toBe('/login/two-factor');
    // Short enough for the bar at 320 px, in German too.
    expect(textOf(root().querySelector(LEVEL_1))).toBe('Two-factor sign-in');
    expect(textOf(root())).toContain('This FinTrack requires a second factor.');
    expect(textOf(root().querySelector('.ft-mfa-key'))).toContain('JBSW Y3DP');
    expect(textOf(document.activeElement)).toBe('Connect your authenticator app');
    expect(document.activeElement?.getAttribute('aria-level')).toBe('2');
  });

  it('the first code signs in; the recovery codes stay until they are saved', async () => {
    const { root, refresh } = await openWithCodes();
    await answerUser(refresh);
    expect(url()).toBe('/login/two-factor');
    expect([...root().querySelectorAll('li')].map(textOf)).toEqual(RECOVERY_CODES);
    expect(root().querySelector('.ft-mfa-key')).toBeNull();
    expect(root().querySelector('button[aria-label="Back"]')).toBeNull();
    click(root(), 'I have saved the codes');
    await refresh();
    expect(url()).toBe('/more');
  });

  it('keeps the codes when the new session cannot be read, and tries again on leaving', async () => {
    const { root, refresh } = await openWithCodes();
    http().expectOne('/api/auth/me').error(new ProgressEvent('error'));
    await refresh();
    expect(root().querySelectorAll('li')).toHaveLength(10);
    click(root(), 'I have saved the codes');
    await answerCsrf('again');
    http().expectOne('/api/auth/me').error(new ProgressEvent('error'));
    await refresh();
    expect(root().querySelectorAll('li')).toHaveLength(10);
    expect(textOf(root().querySelector('.pn-banner-danger'))).not.toBe('');
    click(root(), 'I have saved the codes');
    await answerCsrf('again');
    await answerUser(refresh);
    expect(url()).toBe('/more');
  });

  it('asks before the codes are left another way', async () => {
    const { root, refresh } = await openWithCodes();
    await answerUser(refresh);
    // Not refresh(): the app is not stable while the navigation waits for the answer.
    const dialog = async () => {
      await settle();
      TestBed.inject(ApplicationRef).tick();
      return [...document.body.querySelectorAll<HTMLElement>('[role="alertdialog"]')].at(-1)!;
    };

    const stayed = TestBed.inject(Router).navigateByUrl('/login');
    expect(textOf(await dialog())).toContain('Close without saving the codes?');
    click(await dialog(), 'Back to the codes');
    await stayed;
    await refresh();
    expect(url()).toBe('/login/two-factor');
    expect(root().querySelectorAll('li')).toHaveLength(10);

    const left = TestBed.inject(Router).navigateByUrl('/login');
    click(await dialog(), 'Close anyway');
    await left;
    await refresh();
    // Signed in meanwhile, so the sign-in page leads on to the start page.
    expect(url()).toBe('/more');
  });

  it('leaving while the first code is checked waits for the answer: the codes come only once', async () => {
    const { root, refresh } = await openWithKey();
    typeInto(root(), 'code', '123456');
    click(root(), 'Turn on');
    await settle();
    const confirm = http().expectOne(CONFIRM);
    root().querySelector<HTMLButtonElement>('button[aria-label="Back"]')!.click();
    await settle();
    expect(url()).toBe('/login/two-factor');
    confirm.flush({ status: 'signedIn', recoveryCodes: RECOVERY_CODES });
    await answerCsrf('signed-in');
    http().expectOne('/api/auth/me').flush(me());
    await settle();
    TestBed.inject(ApplicationRef).tick();
    const dialog = [...document.body.querySelectorAll<HTMLElement>('[role="alertdialog"]')].at(-1)!;
    expect(textOf(dialog)).toContain('Close without saving the codes?');
    click(dialog, 'Back to the codes');
    await refresh();
    expect(url()).toBe('/login/two-factor');
    expect(root().querySelectorAll('li')).toHaveLength(10);
  });

  it('shows a wrong code at the field', async () => {
    const { root, refresh } = await openWithKey();
    typeInto(root(), 'code', '000000');
    click(root(), 'Turn on');
    await respond(
      refresh,
      CONFIRM,
      (path) =>
        failWith(path, 400, ErrorCode.VALIDATION_FAILED, {
          errors: { code: field('MFA_CODE_INVALID') },
        }),
      false,
    );
    expect(textOf(fieldOf(root(), 'code'))).toContain('The code is wrong');
    expect(url()).toBe('/login/two-factor');
  });

  it('a key that expired starts again with a new one', async () => {
    const { root, refresh } = await openWithKey();
    typeInto(root(), 'code', '123456');
    click(root(), 'Turn on');
    await respond(
      refresh,
      CONFIRM,
      (path) => failWith(path, 409, ErrorCode.MFA_ENROLMENT_EXPIRED),
      false,
    );
    expect(textOf(root())).toContain('The set-up has expired. Start again.');
    expect(root().querySelector('.ft-mfa-key')).toBeNull();
    click(root(), 'Start again');
    await settle();
    http()
      .expectOne(ENROL)
      .flush({ ...ENROLMENT, secret: 'NEWSECRET234' });
    await refresh();
    expect(textOf(root().querySelector('.ft-mfa-key'))).toBe('NEWS ECRE T234');
  });

  it('an expired sign-in leads back to the password and says why', async () => {
    const { root, refresh } = await openWithKey();
    typeInto(root(), 'code', '123456');
    click(root(), 'Turn on');
    await respond(
      refresh,
      CONFIRM,
      (path) => failWith(path, 401, ErrorCode.MFA_SIGN_IN_EXPIRED),
      false,
    );
    await refresh();
    expect(url()).toBe('/login');
    expect(textOf(root().querySelector('pn-banner'))).toContain('The sign-in has expired.');
  });

  it('set up elsewhere meanwhile: back to the password, now with a code', async () => {
    const { root, refresh } = await signIn();
    failWith(ENROL, 409, ErrorCode.MFA_ALREADY_ENABLED);
    await refresh();
    await refresh();
    expect(url()).toBe('/login');
    expect(textOf(root().querySelector('pn-banner'))).toContain('Sign in again with a code.');
  });

  it('shows an error while asking for the key and tries again', async () => {
    const { root, refresh } = await signIn();
    failWith(ENROL, 429, ErrorCode.RATE_LIMITED, { headers: { 'Retry-After': '60' } });
    await refresh();
    expect(textOf(root().querySelector('pn-banner'))).toContain('Try again in 1 minute.');
    expect(button(root(), 'Start again')).toBeDefined();
    click(root(), 'Start again');
    await settle();
    http().expectOne(ENROL).flush(ENROLMENT);
    await refresh();
    expect(root().querySelector('.ft-mfa-key')).not.toBeNull();
  });

  it('Back leads to the password and drops the pending sign-in', async () => {
    const { root, refresh } = await openWithKey();
    root().querySelector<HTMLButtonElement>('button[aria-label="Back"]')!.click();
    await refresh();
    expect(url()).toBe('/login');
    expect(TestBed.inject(SessionService).pendingStep()).toBeNull();
  });

  it('a key that cannot be fetched any more moves nobody who has left', async () => {
    const { harness, refresh } = await signIn();
    const enrol = http().expectOne(ENROL);
    await harness.navigateByUrl('/forgot-password');
    enrol.flush(
      { type: 'about:blank', title: 'x', status: 401, code: 'MFA_SIGN_IN_EXPIRED', params: {} },
      { status: 401, statusText: 'Unauthorized' },
    );
    await refresh();
    expect(url()).toBe('/forgot-password');
  });

  it('opened without a pending sign-in (a reload) it leads to A03', async () => {
    await openPage('/login/two-factor');
    expect(url()).toBe('/login');
  });

  it('keeps key and recovery codes in memory only', async () => {
    const { root, refresh } = await openWithKey();
    expect(await keptByBrowser()).not.toContain(ENROLMENT.secret);
    typeInto(root(), 'code', '123456');
    click(root(), 'Turn on');
    await settle();
    http().expectOne(CONFIRM).flush({ status: 'signedIn', recoveryCodes: RECOVERY_CODES });
    await answerCsrf('signed-in');
    await answerUser(refresh);
    expect(await keptByBrowser()).not.toContain(RECOVERY_CODES[0]);
    const stored = Array.from({ length: storage.length }, (_, i) =>
      storage.getItem(storage.key(i)!),
    );
    expect(stored.join()).not.toMatch(/JBSW|AAAA/);
  });
});
