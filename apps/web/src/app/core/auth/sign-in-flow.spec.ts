import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, type Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { PUSH_CLICK_PATH, PUSH_TEST_CLICK_PATH } from '@fintrack/shared';
import {
  answerCsrf,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
} from '../../../testing/test-app';
import { signedInGuard, signedOutGuard } from './guards';
import { SessionService } from './session.service';
import { SignInFlow } from './sign-in-flow';

@Component({ template: '' })
class Blank {}

const routes: Routes = [
  { path: 'welcome', canActivate: [signedOutGuard], component: Blank },
  { path: 'login', canActivate: [signedOutGuard], component: Blank },
  { path: 'login/code', component: Blank },
  { path: 'unavailable', component: Blank },
  {
    path: '',
    canActivate: [signedInGuard],
    children: [
      { path: '', pathMatch: 'full', component: Blank },
      { path: '**', component: Blank },
    ],
  },
];

describe('the page of a tapped notification (ADR 0031)', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
  afterEach(() => http().verify());

  const url = () => TestBed.inject(Router).url;
  const flow = () => TestBed.inject(SignInFlow);

  /** Opens an address while nobody is signed in, and goes on to the sign-in. */
  async function openSignedOut(address: string) {
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl(address);
    await startSession({}, null);
    await navigation;
    expect(url()).toBe('/welcome');
    await harness.navigateByUrl('/login');
  }
  async function signIn(status: 'signedIn' | 'mfaRequired' = 'signedIn') {
    const done = TestBed.inject(SessionService).signIn('user@example.com', 'my password 123');
    await answerCsrf('pre');
    http().expectOne('/api/auth/login').flush({ status });
    if (status === 'signedIn') {
      await answerCsrf('new');
      http().expectOne('/api/auth/me').flush(me());
    }
    await done;
    await flow().next();
  }

  it.each([PUSH_CLICK_PATH, PUSH_TEST_CLICK_PATH])('opens %s after the sign-in', async (path) => {
    await openSignedOut(path);
    await signIn();
    expect(url()).toBe(path);
    // Only once.
    await flow().next();
    expect(url()).toBe('/');
  });

  it('keeps it while the second factor is missing', async () => {
    await openSignedOut(PUSH_CLICK_PATH);
    await signIn('mfaRequired');
    expect(url()).toBe('/login/code');
    const done = TestBed.inject(SessionService).verifyCode('123456');
    await answerCsrf('pre');
    http().expectOne('/api/auth/mfa/verify').flush({ status: 'signedIn' });
    await answerCsrf('new');
    http().expectOne('/api/auth/me').flush(me());
    await done;
    await flow().next();
    expect(url()).toBe(PUSH_CLICK_PATH);
  });

  it.each(['/goals', '/notifications?next=https://example.com', '/settings'])(
    'opens the start page after %s, as before',
    async (path) => {
      await openSignedOut(path);
      await signIn();
      expect(url()).toBe('/');
    },
  );

  it('opens it once FinTrack can be reached', async () => {
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl(PUSH_CLICK_PATH);
    await settle();
    http().expectOne('/api/config').flush('down', { status: 503, statusText: 'Unavailable' });
    await navigation;
    expect(url()).toBe('/unavailable');
    const again = TestBed.inject(SessionService).restart();
    await startSession({}, me());
    await again;
    await flow().next();
    expect(url()).toBe(PUSH_CLICK_PATH);
  });
});
