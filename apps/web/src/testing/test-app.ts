// Test helpers for the web app: the providers a page or service needs (HTTP with FinTrack's
// interceptor against Angular's testing backend, router, Transloco with both translation files,
// in-memory device storage) and small helpers for answering API requests. Used by specs only.
import {
  type HttpInterceptorFn,
  HttpResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type EnvironmentProviders, type Provider, importProvidersFrom } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, type Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type {
  AccountInfo,
  BankInfo,
  ConfigResponse,
  ErrorCode,
  FieldError,
  MeResponse,
  MfaStatusResponse,
  NotificationListResponse,
  OverviewResponse,
  PreferencesResponse,
  RateInfo,
  SessionInfo,
} from '@fintrack/shared';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { of } from 'rxjs';
import de from '../../public/i18n/de.json';
import en from '../../public/i18n/en.json';
import { apiInterceptor } from '../app/core/api/api.interceptor';
import { offlineInterceptor } from '../app/core/offline/offline.interceptor';
import { SessionService } from '../app/core/auth/session.service';
import { WIDE_LAYOUT_QUERY } from '../app/core/layout/wide-layout';
import { provideAppRouter } from '../app/core/routing/app-router';
import { APPEARANCE_STORAGE, COLOR_SCHEME_QUERY } from '../app/core/theme/theme.service';
import { provideIcuTranspiler } from '../app/i18n/icu-transpiler';
import { DEVICE_LANGUAGE, LANGUAGE_STORAGE, LanguageService } from '../app/i18n/language.service';
import { translocoConfig } from '../app/i18n/transloco-config';
import { stopIfAbandoned } from './abandoned-test';
import { nothingShared } from './overview';

/** A `Storage` in memory, so tests can check what the app writes to the device. */
export class MemoryStorage implements Storage {
  private readonly items = new Map<string, string>();
  get length(): number {
    return this.items.size;
  }
  clear(): void {
    this.items.clear();
  }
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.items.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.items.delete(key);
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

export interface TestAppOptions {
  routes?: Routes;
  deviceLanguage?: string;
  languageStorage?: Storage;
  appearanceStorage?: Storage;
  /**
   * What the API answers for the accounts of a household, which the shell reads on every page for its
   * tab and badge (none by default). With `backend` the spec answers the request itself.
   */
  accounts?: AccountInfo[] | 'backend';
  /**
   * What the API answers for the banks of a household, which the pages with banks read for the own
   * logos (none by default). With `backend` the spec answers the request itself.
   */
  banks?: BankInfo[] | 'backend';
  /**
   * What the API answers for the years with bookings, which S06 reads for its row “All transactions”
   * (none by default). With `backend` the spec answers the request itself.
   */
  years?: number[] | 'backend';
  /**
   * What the API answers for the savings rates of a household, which S08 reads for its filter (none by
   * default). With `backend` the spec answers the request itself.
   */
  rates?: RateInfo[] | 'backend';
  /**
   * What the API answers for the overview, which the start page S01 reads whenever a spec signs in or
   * leaves for the start page (nothing shared by default). With `backend` the spec answers it itself.
   */
  overview?: OverviewResponse | 'backend';
  /**
   * What the API answers for the notifications, which the bell in the page headers reads when a
   * session starts or the household changes (none by default). With `backend` the spec answers it
   * itself.
   */
  notifications?: NotificationListResponse | 'backend';
  /**
   * What the API answers for the visible sections of the pages (B23), which S07 and S09 read in
   * `GET /api/me/preferences` (the defaults for every household by default). With `backend` the spec
   * answers the request itself, also for what else is in the preferences.
   */
  pageViews?: PreferencesResponse['pageViews'] | 'backend';
}

const ACCOUNTS_URL = /^\/api\/households\/[^/]+\/accounts$/;
const BANKS_URL = /^\/api\/households\/[^/]+\/banks$/;
const YEARS_URL = /^\/api\/households\/[^/]+\/bookings\/years$/;
const RATES_URL = /^\/api\/households\/[^/]+\/rates$/;
const OVERVIEW_URL = /^\/api\/households\/[^/]+\/overview$/;
const NOTIFICATIONS_URL = /^\/api\/notifications$/;
const PREFERENCES_URL = /^\/api\/me\/preferences$/;
const NO_NOTIFICATIONS: NotificationListResponse = { items: [], unreadCount: 0 };
/** Nothing for `backend`; otherwise answers every GET of `url` with `body`. */
const answering = (url: RegExp, body: unknown): HttpInterceptorFn[] =>
  body === 'backend'
    ? []
    : [
        (request, next) =>
          request.method === 'GET' && url.test(request.url)
            ? of(new HttpResponse({ status: 200, body }))
            : next(request),
      ];

/** Providers for a spec that renders FinTrack pages or uses its services. */
export function provideTestApp(options: TestAppOptions = {}): (Provider | EnvironmentProviders)[] {
  return [
    provideHttpClient(
      withInterceptors([
        apiInterceptor,
        offlineInterceptor,
        ...answering(ACCOUNTS_URL, options.accounts ?? []),
        ...answering(BANKS_URL, options.banks ?? []),
        ...answering(YEARS_URL, options.years ?? []),
        ...answering(RATES_URL, options.rates ?? []),
        ...answering(OVERVIEW_URL, options.overview ?? nothingShared),
        ...answering(NOTIFICATIONS_URL, options.notifications ?? NO_NOTIFICATIONS),
        ...answering(
          PREFERENCES_URL,
          options.pageViews === 'backend' ? 'backend' : { pageViews: options.pageViews ?? {} },
        ),
      ]),
    ),
    provideHttpClientTesting(),
    provideAppRouter(options.routes ?? []),
    importProvidersFrom(
      TranslocoTestingModule.forRoot({ langs: { de, en }, translocoConfig, preloadLangs: true }),
    ),
    // After the testing module, which brings its own transpiler.
    provideIcuTranspiler(),
    { provide: DEVICE_LANGUAGE, useValue: options.deviceLanguage ?? 'en-GB' },
    { provide: LANGUAGE_STORAGE, useValue: options.languageStorage ?? new MemoryStorage() },
    { provide: APPEARANCE_STORAGE, useValue: options.appearanceStorage ?? new MemoryStorage() },
    { provide: COLOR_SCHEME_QUERY, useValue: undefined },
    // The phone layout, however wide the test environment says its window is; provide it after this.
    { provide: WIDE_LAYOUT_QUERY, useValue: undefined },
  ];
}

/** Lets pending promises and timers of zero length run (the interceptor awaits the CSRF token). */
export const settle = async (rounds = 3): Promise<void> => {
  for (let i = 0; i < rounds; i++) await new Promise((resolve) => setTimeout(resolve));
  stopIfAbandoned();
};

export const http = (): HttpTestingController => {
  stopIfAbandoned();
  return TestBed.inject(HttpTestingController);
};

/** An RFC 9457 problem body as the API sends it. */
export function problem(
  status: number,
  code: ErrorCode,
  errors?: Record<string, FieldError>,
): Record<string, unknown> {
  return {
    type: 'about:blank',
    title: 'Error',
    status,
    code,
    params: {},
    ...(errors ? { errors } : {}),
  };
}

/** Answers a request with a problem body. */
export function failWith(
  url: string | { method: string; url: string },
  status: number,
  code: ErrorCode,
  options: { errors?: Record<string, FieldError>; headers?: Record<string, string> } = {},
): void {
  http()
    .expectOne(url)
    .flush(problem(status, code, options.errors), {
      status,
      statusText: 'Error',
      headers: { 'Content-Type': 'application/problem+json', ...options.headers },
    });
}

/** Answers the next `GET /api/auth/csrf`. */
export async function answerCsrf(token = 'csrf-1'): Promise<void> {
  await settle();
  // A page behind a lazy route asks for it only once its chunk is loaded.
  const request = await vi.waitFor(() =>
    http().expectOne({ method: 'GET', url: '/api/auth/csrf' }),
  );
  request.flush({ csrfToken: token });
  await settle();
}

export const field = (code: string, params: Record<string, unknown> = {}): FieldError => ({
  code,
  params,
});

/** A signed-in user as `GET /api/auth/me` returns it. */
export function me(
  overrides: Partial<MeResponse['user']> = {},
  language: 'de' | 'en' | null = null,
): MeResponse {
  return {
    user: {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Test User',
      email: 'user@example.com',
      isInstanceAdmin: false,
      ...overrides,
    },
    preferences: { theme: 'system', accent: 'petrol', palette: 'standard', language },
    households: [
      {
        id: '22222222-2222-4222-8222-222222222222',
        name: null,
        isPrivate: true,
        role: 'admin',
        canEdit: true,
        timeZone: 'Europe/Berlin',
      },
    ],
    activeHouseholdId: '22222222-2222-4222-8222-222222222222',
    activeMembership: {
      householdId: '22222222-2222-4222-8222-222222222222',
      isPrivate: true,
      role: 'admin',
      canEdit: true,
      shareGoals: true,
      shareRates: true,
      shareBalances: true,
      shareExemption: true,
    },
  };
}

/** What `GET /api/config` says unless a spec wants something else. */
export const CONFIG: ConfigResponse = {
  setupRequired: false,
  registrationMode: 'invite',
  mailEnabled: false,
  localMfa: 'optional',
  pushEnabled: false,
  vapidPublicKey: null,
};

/** Starts the session: answers `GET /api/config` and, unless setup is required, `GET /api/auth/me`. */
export async function startSession(
  config: Partial<ConfigResponse> = {},
  user: MeResponse | null = null,
): Promise<void> {
  const cfg: ConfigResponse = { ...CONFIG, ...config };
  const started = TestBed.inject(SessionService).start();
  await settle();
  http().expectOne('/api/config').flush(cfg);
  await settle();
  if (!cfg.setupRequired) {
    if (user) http().expectOne('/api/auth/me').flush(user);
    else failWith('/api/auth/me', 401, 'UNAUTHENTICATED');
  }
  await started;
}

const MFA_OFF: MfaStatusResponse = {
  enabled: false,
  enabledAt: null,
  recoveryCodesLeft: 0,
  policy: 'optional',
};

/** A menu that stands on the page itself: a `pn-menu` without its trigger does, also without items. */
export const menuInPlace = (root: HTMLElement) => root.querySelector('.pn-menu');

/**
 * Opens a signed-in page as "Test User" (English, or the given user). With `sessions` it answers
 * what the profile asks for: `GET /api/me/sessions` and `GET /api/me/mfa` (off, unless given).
 */
export async function openSignedIn(
  url: string,
  sessions: SessionInfo[] | null = null,
  user: MeResponse = me({}, 'en'),
  mfa: MfaStatusResponse = MFA_OFF,
  config: Partial<ConfigResponse> = {},
) {
  const harness = await RouterTestingHarness.create();
  // As at the start of the app; without it the router does not notice a step back in the history.
  TestBed.inject(Router).setUpLocationChangeListener();
  const navigation = harness.navigateByUrl(url);
  await startSession(config, user);
  await navigation;
  await settle();
  if (sessions) {
    http().expectOne('/api/me/sessions').flush(sessions);
    http().expectOne('/api/me/mfa').flush(mfa);
  }
  const refresh = async () => {
    await settle();
    harness.detectChanges();
    await harness.fixture.whenStable();
  };
  await refresh();
  return { harness, root: harness.fixture.nativeElement as HTMLElement, refresh };
}

/** Opens a page before sign-in (nobody signed in, English). */
export async function openPage(url: string, config: Partial<ConfigResponse> = {}) {
  TestBed.inject(LanguageService).useAccountLanguage('en');
  const harness = await RouterTestingHarness.create();
  const navigation = harness.navigateByUrl(url);
  await startSession(config, null);
  await navigation;
  await settle();
  harness.detectChanges();
  const root = harness.routeNativeElement as HTMLElement;
  const refresh = async () => {
    await settle();
    harness.detectChanges();
    await harness.fixture.whenStable();
  };
  return { harness, root, refresh };
}

/** Answers the CSRF token (unless `csrf` is false), then the request; refreshes the page. */
export async function respond(
  refresh: () => Promise<void>,
  url: string,
  answer: (url: string) => void,
  csrf = true,
): Promise<void> {
  if (csrf) await answerCsrf();
  else await settle();
  answer(url);
  await refresh();
}

/** Types into the field named `name` as a user would (Pane fields listen to `input`). */
export function typeInto(root: ParentNode, name: string, value: string): void {
  const input = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    `:is(input, textarea)[name="${name}"]`,
  );
  if (!input) throw new Error(`no field named ${name}`);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Pastes `text` into the input named `name` as a browser does: a cancelable `beforeinput`, then the
 * text at the caret and an `input` event, both of the type `insertFromPaste`.
 */
export function pasteInto(root: ParentNode, name: string, text: string): void {
  const input = root.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  if (!input) throw new Error(`no input named ${name}`);
  input.focus();
  const paste = { inputType: 'insertFromPaste', data: text, bubbles: true };
  if (!input.dispatchEvent(new InputEvent('beforeinput', { ...paste, cancelable: true }))) return;
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  input.value = input.value.slice(0, start) + text + input.value.slice(end);
  input.dispatchEvent(new InputEvent('input', paste));
}

/** The button whose visible text is `text` (trimmed), or undefined. */
export function button(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === text,
  );
}

/** Clicks the button whose visible text is `text`; fails when there is none. */
export function click(root: ParentNode, text: string): void {
  const target = button(root, text);
  if (!target) throw new Error(`no button "${text}"`);
  target.click();
}

/** Takes the focus away, as a browser does when the focused button is disabled. */
export function blur(): void {
  (document.activeElement as HTMLElement | null)?.blur();
}

/** What has the focus: the `name` of a field, otherwise the name or the text of a button. */
export function focused(): string {
  const element = document.activeElement;
  if (!element || element === document.body) return 'nothing';
  return element.getAttribute('name') ?? element.getAttribute('aria-label') ?? textOf(element);
}

/** Chooses an option of the select labelled `label` as a user would. */
export function choose(root: ParentNode, label: string, option: string): void {
  const select = [...root.querySelectorAll('pn-select')]
    .find((s) => textOf(s.querySelector('label')) === label)
    ?.querySelector('select');
  const index = [...(select?.options ?? [])].findIndex((o) => textOf(o) === option);
  if (!select || index < 0) throw new Error(`no option "${option}" in "${label}"`);
  select.selectedIndex = index;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

/** The `pn-text-field` or `pn-date-field` around the input named `name`. */
export function fieldOf(root: ParentNode, name: string): HTMLElement {
  const input = root.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  const host = input?.closest<HTMLElement>('pn-text-field, pn-date-field');
  if (!host) throw new Error(`no field named ${name}`);
  return host;
}

export const textOf = (element: Element | null | undefined): string =>
  (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** Level-1 headings: `<h1>` and the compact nav bar's title (`role=heading`, `aria-level=1`). */
export const LEVEL_1 = 'h1, [role="heading"][aria-level="1"]';

/** Presses three times and expects a screen reader to hear `text` in the live region each time. */
export async function expectAnnouncedEachTime(
  root: HTMLElement,
  text: string,
  press: () => void,
  region = '[role="alert"]',
): Promise<void> {
  const alert = root.querySelector(region);
  if (!alert) throw new Error('no live region');
  const announced: string[] = [];
  const observer = new MutationObserver(() => announced.push(textOf(alert)));
  observer.observe(alert, { childList: true, characterData: true, subtree: true });
  for (let times = 1; times <= 3; times++) {
    press();
    await vi.waitFor(() => expect(announced.filter((heard) => heard === text)).toHaveLength(times));
  }
  observer.disconnect();
  expect(announced.filter((heard) => heard === '')).toHaveLength(2);
}
