import { Component, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, type Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { PUSH_CLICK_PATH, PUSH_TEST_CLICK_PATH } from '@fintrack/shared';
import { FakePush } from '../../../testing/push';
import {
  answerCsrf,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
} from '../../../testing/test-app';
import { signedInGuard, signedOutGuard } from '../auth/guards';
import { SessionService } from '../auth/session.service';
import { SignInFlow } from '../auth/sign-in-flow';
import { UnsavedInput } from '../routing/unsaved-input';
import { PushTap } from './push-tap';

@Component({ template: '' })
class Blank {}

const typed = signal(false);

@Component({ template: '' })
class Form {
  constructor() {
    inject(UnsavedInput).watch(typed);
  }
}

const routes: Routes = [
  { path: 'welcome', canActivate: [signedOutGuard], component: Blank },
  { path: 'login', canActivate: [signedOutGuard], component: Blank },
  { path: 'invitation', component: Blank },
  {
    path: '',
    canActivate: [signedInGuard],
    children: [
      { path: 'profile', component: Form },
      { path: '**', component: Blank },
    ],
  },
];

const tapOn = (path: unknown) => ({ action: '', notification: { title: 'x', data: { path } } });

describe('a tap on a notification while the app is open (ADR 0031)', () => {
  let push: FakePush;
  let visibility: DocumentVisibilityState;

  beforeEach(() => {
    push = new FakePush();
    visibility = 'visible';
    typed.set(false);
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    TestBed.configureTestingModule({ providers: [...provideTestApp({ routes }), push.providers] });
    TestBed.inject(PushTap);
  });
  afterEach(() => {
    document.querySelector('.pn-layer')?.remove();
    http().verify();
  });

  const url = () => TestBed.inject(Router).url;

  async function open(address: string, signedIn = true) {
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl(address);
    await startSession({}, signedIn ? me() : null);
    await navigation;
    return harness;
  }
  async function tap(message: unknown) {
    push.notificationClicks.next(message as object);
    await settle();
  }

  it.each([PUSH_CLICK_PATH, PUSH_TEST_CLICK_PATH])('opens %s with the router', async (path) => {
    await open('/goals');
    await tap(tapOn(path));
    expect(url()).toBe(path);
  });

  it.each([
    ['another page', tapOn('/profile')],
    ['another site', tapOn('https://example.org/notifications')],
    ['something that is no address', tapOn(7)],
    ['nothing', { action: '', notification: {} }],
    ['nothing at all', null],
  ])('stays for a message that leads to %s', async (_, message) => {
    await open('/goals');
    await tap(message);
    expect(url()).toBe('/goals');
  });

  it('stays while a sheet or a dialog is open', async () => {
    await open('/goals');
    const layer = document.createElement('div');
    layer.className = 'pn-layer';
    document.body.append(layer);
    await tap(tapOn(PUSH_CLICK_PATH));
    expect(url()).toBe('/goals');
  });

  it('stays while the page has input that is not saved', async () => {
    const harness = await open('/profile');
    typed.set(true);
    await tap(tapOn(PUSH_CLICK_PATH));
    expect(url()).toBe('/profile');

    // The page is gone, and with it what was typed there.
    await harness.navigateByUrl('/goals');
    await tap(tapOn(PUSH_CLICK_PATH));
    expect(url()).toBe(PUSH_CLICK_PATH);
  });

  it('stays on a page outside the signed-in frame, such as an invitation', async () => {
    await open('/invitation');
    await tap(tapOn(PUSH_CLICK_PATH));
    expect(url()).toBe('/invitation');
  });

  it('leaves the sign-in as it is and opens the page after it', async () => {
    const harness = await open('/goals', false);
    await harness.navigateByUrl('/login');
    await tap(tapOn(PUSH_CLICK_PATH));
    expect(url()).toBe('/login');

    const done = TestBed.inject(SessionService).signIn('user@example.com', 'my password 123');
    await answerCsrf('pre');
    http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
    await answerCsrf('new');
    http().expectOne('/api/auth/me').flush(me());
    await done;
    await TestBed.inject(SignInFlow).next();
    expect(url()).toBe(PUSH_CLICK_PATH);
  });

  it('opens it once the app has started, if the tap comes before', async () => {
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl('/goals');
    await tap(tapOn(PUSH_CLICK_PATH));
    await startSession({}, me());
    await navigation.catch(() => undefined);
    await settle();
    expect(url()).toBe(PUSH_CLICK_PATH);
  });

  it('opens it after the sign-in, if the tap comes before the app knows that nobody is signed in', async () => {
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl('/goals');
    await tap(tapOn(PUSH_CLICK_PATH));
    await startSession({}, null);
    await navigation;
    await settle();
    expect(url()).toBe('/welcome');
    const next = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    await TestBed.inject(SignInFlow).next();
    expect(next).toHaveBeenCalledWith(PUSH_CLICK_PATH);
  });

  it('moves only the window that comes to the front, not the others', async () => {
    await open('/goals');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      visibility = 'hidden';
      push.notificationClicks.next(tapOn(PUSH_CLICK_PATH));
      vi.advanceTimersByTime(60_000);
    } finally {
      vi.useRealTimers();
    }
    // Much later the user comes back to this one.
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(url()).toBe('/goals');

    visibility = 'hidden';
    push.notificationClicks.next(tapOn(PUSH_CLICK_PATH));
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(url()).toBe(PUSH_CLICK_PATH);
  });
});
