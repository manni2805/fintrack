import { Injectable, inject } from '@angular/core';
import { type Observable, Subject } from 'rxjs';
import { PushMark } from './push-mark';
import { PUSH_PLATFORM } from './push-platform';

/** The service worker is registered 30 seconds after the start at the latest. */
const READY_MS = 35_000;
/** The browser asks its push service, which may not answer. */
const PATIENCE_MS = 20_000;

/** Why the browser has no subscription: its service worker or its push service did not answer. */
export class PushUnavailableError extends Error {
  constructor(readonly reason: 'notReady' | 'service') {
    super(reason);
    this.name = 'PushUnavailableError';
  }
}

/** Fails with `error` when `work` takes longer than `ms`. */
export function within<T>(work: Promise<T>, ms: number, error: Error): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(error), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

const bytesOf = (key: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

/** Whether the subscription takes messages of this `applicationServerKey`. */
export function hasKey(subscription: PushSubscription, key: string): boolean {
  const own = subscription.options.applicationServerKey;
  if (!own) return false;
  const [a, b] = [new Uint8Array(own), bytesOf(key)];
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

/**
 * The Web Push subscription of this browser and the mark of the person who turned it on (ADR 0031).
 * It knows nothing of FinTrack's API, so that signing out can use it: `release()` ends messages at
 * once and never waits for anything. `PushDevice` does the rest.
 */
@Injectable({ providedIn: 'root' })
export class PushBrowser {
  readonly platform = inject(PUSH_PLATFORM);
  readonly mark = inject(PushMark);
  private readonly releasedSubject = new Subject<void>();
  private queue: Promise<unknown> = Promise.resolve();
  private current = 0;

  /** Emits when signing out ended the messages here. */
  readonly released: Observable<void> = this.releasedSubject.asObservable();

  /** Changes with every decision about this device: what began before is out of date. */
  get turn(): number {
    return this.current;
  }

  nextTurn(): number {
    return ++this.current;
  }

  /** One after the other, so that an older step never undoes a later one. */
  run<T>(step: () => Promise<T>): Promise<T> {
    const result = this.queue.then(step);
    this.queue = result.catch(() => undefined);
    return result;
  }

  /**
   * Signing out: nobody gets messages here any more. It counts from this moment on, also if the app
   * is closed now: without the mark the next start ends what is left.
   */
  release(): void {
    this.mark.clear();
    this.nextTurn();
    this.releasedSubject.next();
    const ended = this.unsubscribe().catch(() => undefined);
    void this.run(() => ended);
  }

  async existing(): Promise<PushSubscription | null> {
    if (!this.platform) return null;
    return within(this.platform.existing(), PATIENCE_MS, new PushUnavailableError('service'));
  }

  /** Asks the browser for a subscription for this key. */
  async subscribe(key: string): Promise<PushSubscription> {
    if (!this.platform) throw new PushUnavailableError('notReady');
    const ready = new PushUnavailableError('notReady');
    const manager = await within(this.platform.manager(), READY_MS, ready);
    const pending = manager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: bytesOf(key),
    });
    try {
      return await within(pending, PATIENCE_MS, new PushUnavailableError('service'));
    } catch (error) {
      // It may still come. Nobody waits for it then.
      void pending
        .then((late) => (this.mark.read() ? undefined : late.unsubscribe()))
        .catch(() => undefined);
      throw error instanceof PushUnavailableError ? error : new PushUnavailableError('service');
    }
  }

  /** Ends the subscription; throws if the browser still has one afterwards. */
  async unsubscribe(): Promise<void> {
    const subscription = await this.existing();
    if (!subscription) return;
    const error = new PushUnavailableError('service');
    if (await within(subscription.unsubscribe(), PATIENCE_MS, error)) return;
    if (await this.existing()) throw error;
  }
}
