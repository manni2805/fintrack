import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, type Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { ConfigResponse, MeResponse } from '@fintrack/shared';
import { http, me, provideTestApp, settle, startSession } from '../../../testing/test-app';
import { UnavailablePage } from '../../features/auth/unavailable-page';
import {
  instanceReadyGuard,
  registrationOpenGuard,
  setupGuard,
  signedInGuard,
  signedOutGuard,
} from './guards';

@Component({ template: '' })
class Blank {}

/** The route table of app.routes.ts with blank pages: the guards decide, not the pages. */
const routes: Routes = [
  { path: 'setup', canActivate: [setupGuard], component: Blank },
  { path: 'welcome', canActivate: [signedOutGuard], component: Blank },
  { path: 'register', canActivate: [signedOutGuard, registrationOpenGuard], component: Blank },
  { path: 'login', canActivate: [signedOutGuard], component: Blank },
  { path: 'forgot-password', canActivate: [signedOutGuard], component: Blank },
  { path: 'reset-password', canActivate: [instanceReadyGuard], component: Blank },
  { path: 'invitation', canActivate: [instanceReadyGuard], component: Blank },
  { path: 'unavailable', component: UnavailablePage },
  {
    path: '',
    canActivate: [signedInGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'more' },
      { path: 'more', component: Blank },
      { path: 'profile', component: Blank },
      { path: 'settings', component: Blank },
    ],
  },
  { path: '**', redirectTo: '' },
];

describe('start-up routing and guards', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
  afterEach(() => http().verify());

  async function open(
    url: string,
    config: Partial<ConfigResponse>,
    user: MeResponse | null = me(),
  ) {
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl(url);
    await startSession(config, user);
    await navigation;
    return TestBed.inject(Router).url;
  }
  const signedOut = null;

  it.each(['/', '/login', '/more', '/settings', '/anything'])(
    'leads %s to the setup while no user exists',
    async (url) => {
      expect(await open(url, { setupRequired: true }, signedOut)).toBe('/setup');
    },
  );

  it.each(['/', '/more', '/profile', '/settings', '/setup'])(
    'leads a signed-out visitor from %s to the welcome page',
    async (url) => {
      expect(await open(url, {}, signedOut)).toBe('/welcome');
    },
  );

  it.each(['/', '/welcome', '/login', '/register', '/setup', '/forgot-password'])(
    'leads a signed-in user from %s to the start page',
    async (url) => {
      expect(await open(url, { registrationMode: 'open' })).toBe('/more');
    },
  );

  it('opens sign-up only in registration mode open', async () => {
    expect(await open('/register', { registrationMode: 'invite' }, signedOut)).toBe('/welcome');
  });

  it('opens sign-up in registration mode open', async () => {
    expect(await open('/register', { registrationMode: 'open' }, signedOut)).toBe('/register');
  });

  it('keeps a signed-in user on the pages they open', async () => {
    expect(await open('/settings', {})).toBe('/settings');
  });

  it.each(['/reset-password', '/invitation'])('opens %s with or without a session', async (url) => {
    expect(await open(url, {}, signedOut)).toBe(url);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: provideTestApp({ routes }) });
    expect(await open(url, {})).toBe(url);
  });

  it('shows the unavailable page when the API cannot be reached, and tries again', async () => {
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl('/more');
    await settle();
    http().expectOne('/api/config').flush('down', { status: 503, statusText: 'Unavailable' });
    await navigation;
    expect(TestBed.inject(Router).url).toBe('/unavailable');
    await harness.fixture.whenStable();
    const page = harness.routeNativeElement as HTMLElement;
    expect(page.textContent).toContain('be reached');
    [...page.querySelectorAll('button')].find((b) => b.textContent?.includes('Try again'))?.click();
    await startSession({}, me());
    await settle();
    expect(TestBed.inject(Router).url).toBe('/more');
  });
});
