// Helpers for specs about reading without a connection (ADR 0014, 0028): a real IndexedDB in memory,
// which jsdom lacks, and an app that is closed and started again on the same device.
import { TestBed } from '@angular/core/testing';
import type { MeResponse } from '@fintrack/shared';
import { IDBFactory } from 'fake-indexeddb';
import { SessionService } from '../app/core/auth/session.service';
import { type TestAppOptions, http, provideTestApp, settle } from './test-app';

const setDatabases = (value: unknown) =>
  Object.defineProperty(window, 'indexedDB', { value, configurable: true });

/** A device that has never run FinTrack. Call `removeDevice()` after the test. */
export function newDevice(): void {
  localStorage.clear();
  setDatabases(new IDBFactory());
}

export function removeDevice(): void {
  Reflect.deleteProperty(window, 'indexedDB');
  localStorage.clear();
}

/** Runs `run` while the browser refuses every access to its databases; what they hold stays. */
export async function withoutDatabases(run: () => Promise<void>): Promise<void> {
  const real = window.indexedDB;
  const refuse = () => {
    throw new DOMException('refused', 'SecurityError');
  };
  setDatabases({ open: refuse, deleteDatabase: refuse });
  try {
    await run();
  } finally {
    setDatabases(real);
  }
}

const NOTHING_ANSWERED = {
  accounts: 'backend',
  years: 'backend',
  rates: 'backend',
  overview: 'backend',
  notifications: 'backend',
  pageViews: 'backend',
} as const;

/** Starts the app as a new tab; what the device keeps stays. */
export function openApp(options: TestAppOptions = {}): void {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: provideTestApp({ ...NOTHING_ANSWERED, ...options }),
  });
}

declare const setImmediate: (run: () => void) => void;

/** Lets the database answer, which takes several turns; it uses `setImmediate`, as timers are slow. */
export async function settleStore(): Promise<void> {
  for (let round = 0; round < 3; round++) {
    await settle(1);
    for (let i = 0; i < 40; i++) await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

/** How a request ends without an answer from FinTrack. */
export type Silence = 'no network' | 502 | 503 | 504;

export async function noAnswer(url: string, how: Silence = 'no network'): Promise<void> {
  const request = await vi.waitFor(() => http().expectOne(url));
  if (how === 'no network') request.error(new ProgressEvent('error'));
  else request.flush('<html>Bad gateway</html>', { status: how, statusText: 'Proxy' });
  await settleStore();
}

/** Starts the session while FinTrack does not answer. */
export async function startOffline(how: Silence = 'no network'): Promise<void> {
  const started = TestBed.inject(SessionService).start();
  await noAnswer('/api/config', how);
  await started;
}

/** The answer to the next request of `url`. */
export async function answer(url: string, body: object): Promise<void> {
  (await vi.waitFor(() => http().expectOne(url))).flush(body);
  await settleStore();
}

export const answerMe = (user: MeResponse) => answer('/api/auth/me', user);

/** Everything FinTrack keeps on this device, as one text. */
export async function onDevice(): Promise<string> {
  await settleStore();
  const found: unknown[] = [];
  for (const { name } of await window.indexedDB.databases()) {
    if (!name) continue;
    const database = await done(window.indexedDB.open(name));
    for (const store of database.objectStoreNames) {
      found.push(await done(database.transaction(store).objectStore(store).getAll()));
    }
    database.close();
  }
  return JSON.stringify(found);
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('failed'));
  });
}
