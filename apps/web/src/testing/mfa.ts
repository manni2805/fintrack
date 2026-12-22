// Fixtures and helpers for the second factor (ADR 0024). Used by specs only.
import { type EnvironmentProviders, type Provider, type Type, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { MfaEnrolmentResponse, MfaStatusResponse } from '@fintrack/shared';
import { NEVER } from 'rxjs';
import { PnToast } from '@manni2805/pane/toast';
import { Connectivity } from '../app/core/network/connectivity';
import { LanguageService } from '../app/i18n/language.service';
import { provideTestApp, settle } from './test-app';

export const ENROLMENT: MfaEnrolmentResponse = {
  secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
  otpauthUri:
    'otpauth://totp/FinTrack:user%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=FinTrack&algorithm=SHA1&digits=6&period=30',
};

export const RECOVERY_CODES = Array.from(
  { length: 10 },
  (_, i) => `${'ABCDEFGHJK'.charAt(i).repeat(4)}-EFGH-JKMN-PQRS`,
);

export const mfaStatus = (overrides: Partial<MfaStatusResponse> = {}): MfaStatusResponse => ({
  enabled: true,
  enabledAt: '2026-12-01T08:00:00.000Z',
  recoveryCodesLeft: 10,
  policy: 'optional',
  ...overrides,
});

/**
 * What the browser keeps beyond this page's memory, to look for secrets in it. Of databases and
 * caches only the names: the app has none, so a new one would show up here.
 */
export async function keptByBrowser(): Promise<string> {
  const databases = 'indexedDB' in globalThis ? await indexedDB.databases() : [];
  const caches = 'caches' in globalThis ? await globalThis.caches.keys() : [];
  return JSON.stringify([
    { ...localStorage },
    { ...sessionStorage },
    document.cookie,
    location.href,
    history.state,
    databases,
    caches,
  ]);
}

/**
 * Pane cuts the label of a button with "…" unless the button is a `block`, whose label wraps: at
 * 320 px long German words need the second line.
 */
export function expectLabelsToWrap(root: ParentNode): void {
  const buttons = [...root.querySelectorAll('.pn-btn')];
  expect(buttons.length).toBeGreaterThan(0);
  const cut = buttons.filter((button) => !button.classList.contains('pn-btn-block'));
  expect(cut.map((button) => button.textContent.trim())).toEqual([]);
}

/** For the specs of the steps: English texts, a switchable connection, clipboard and toasts. */
export function setUpStepTest(providers: (Provider | EnvironmentProviders)[] = []) {
  const online = signal(true);
  const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const connectivity: Partial<Connectivity> = {
    online,
    network: online,
    reachable: signal(true),
    answered: NEVER,
    returned: NEVER,
    lost: () => undefined,
    heard: () => undefined,
    reached: () => undefined,
  };
  TestBed.configureTestingModule({
    providers: [provideTestApp(), { provide: Connectivity, useValue: connectivity }, ...providers],
  });
  TestBed.inject(LanguageService).use('en');
  return { online, writeText, toast: vi.spyOn(TestBed.inject(PnToast), 'show') };
}

/** Renders a host component into the document, so focus works. */
export async function renderStep<T>(component: Type<T>) {
  const fixture = TestBed.createComponent(component);
  const root = fixture.nativeElement as HTMLElement;
  document.body.append(root);
  const refresh = async () => {
    await settle();
    fixture.detectChanges();
    await fixture.whenStable();
  };
  await refresh();
  return { root, refresh, host: fixture.componentInstance };
}

/** The first match of `before` stands before the first match of `after` in the document. */
export function expectBefore(root: ParentNode, before: string, after: string): void {
  const first = root.querySelector(before);
  const second = root.querySelector(after);
  if (!first || !second) throw new Error(`no ${first ? after : before}`);
  expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
}
