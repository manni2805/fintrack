// Test helpers for the web app: the providers a page or service needs (HTTP with FinTrack's
// interceptor against Angular's testing backend, router, Transloco with both translation files,
// in-memory device storage) and small helpers for answering API requests. Used by specs only.
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type EnvironmentProviders, type Provider, importProvidersFrom } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type Routes, provideRouter } from '@angular/router';
import type { ErrorCode, FieldError } from '@fintrack/shared';
import { TranslocoTestingModule } from '@jsverse/transloco';
import de from '../../public/i18n/de.json';
import en from '../../public/i18n/en.json';
import { apiInterceptor } from '../app/core/api/api.interceptor';
import { APPEARANCE_STORAGE, COLOR_SCHEME_QUERY } from '../app/core/theme/theme.service';
import { provideIcuTranspiler } from '../app/i18n/icu-transpiler';
import { DEVICE_LANGUAGE, LANGUAGE_STORAGE } from '../app/i18n/language.service';
import { translocoConfig } from '../app/i18n/transloco-config';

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
}

/** Providers for a spec that renders FinTrack pages or uses its services. */
export function provideTestApp(options: TestAppOptions = {}): (Provider | EnvironmentProviders)[] {
  return [
    provideHttpClient(withInterceptors([apiInterceptor])),
    provideHttpClientTesting(),
    provideRouter(options.routes ?? []),
    importProvidersFrom(
      TranslocoTestingModule.forRoot({ langs: { de, en }, translocoConfig, preloadLangs: true }),
    ),
    // After the testing module, which brings its own transpiler.
    provideIcuTranspiler(),
    { provide: DEVICE_LANGUAGE, useValue: options.deviceLanguage ?? 'en-GB' },
    { provide: LANGUAGE_STORAGE, useValue: options.languageStorage ?? new MemoryStorage() },
    { provide: APPEARANCE_STORAGE, useValue: options.appearanceStorage ?? new MemoryStorage() },
    { provide: COLOR_SCHEME_QUERY, useValue: undefined },
  ];
}

/** Lets pending promises and timers of zero length run (the interceptor awaits the CSRF token). */
export const settle = async (rounds = 3): Promise<void> => {
  for (let i = 0; i < rounds; i++) await new Promise((resolve) => setTimeout(resolve));
};

export const http = (): HttpTestingController => TestBed.inject(HttpTestingController);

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
  http().expectOne({ method: 'GET', url: '/api/auth/csrf' }).flush({ csrfToken: token });
  await settle();
}

export const field = (code: string, params: Record<string, unknown> = {}): FieldError => ({
  code,
  params,
});
