// A browser with Web Push for specs (S19, ADR 0031): its permission, its push service and what the
// service worker tells the open app. Used by specs only.
import type { Provider } from '@angular/core';
import { SwPush } from '@angular/service-worker';
import type { ConfigResponse } from '@fintrack/shared';
import { Subject } from 'rxjs';
import { PUSH_STORAGE } from '../app/core/push/push-mark';
import { PUSH_PLATFORM, type PushPlatform } from '../app/core/push/push-platform';
import { MemoryStorage } from './test-app';

const keyOf = (first: number) => Uint8Array.from({ length: 65 }, (_, i) => (i ? first : 4));
const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

export const VAPID_KEY = base64url(keyOf(7));
export const OTHER_VAPID_KEY = base64url(keyOf(9));

/** `GET /api/config` of a FinTrack with Web Push. */
export const WITH_PUSH: Partial<ConfigResponse> = { pushEnabled: true, vapidPublicKey: VAPID_KEY };

export class FakePush {
  permission: NotificationPermission = 'default';
  /** What the user answers when the browser asks. */
  answer: NotificationPermission = 'granted';
  readonly storage = new MemoryStorage();
  readonly messages = new Subject<object>();
  /** What the service worker says about a tap on a notification. */
  readonly notificationClicks = new Subject<object>();
  readonly pushSubscriptionChanges = new Subject<object>();
  /** The subscription the browser has. */
  current: PushSubscription | null = null;
  private count = 0;

  readonly ask = vi.fn(() => {
    if (this.permission === 'default') this.permission = this.answer;
    return Promise.resolve(this.permission);
  });
  readonly subscribe = vi.fn((options?: PushSubscriptionOptionsInit) => {
    this.current ??= this.subscription(options?.applicationServerKey as Uint8Array<ArrayBuffer>);
    return Promise.resolve(this.current);
  });
  /** How the browser ends a subscription; a spec may let it fail. */
  readonly unsubscribe = vi.fn(() => {
    this.current = null;
    return Promise.resolve(true);
  });

  readonly platform: PushPlatform = {
    permission: () => this.permission,
    ask: this.ask,
    existing: () => Promise.resolve(this.current),
    manager: () => Promise.resolve({ subscribe: this.subscribe } as unknown as PushManager),
  };

  readonly providers: Provider[] = [
    { provide: PUSH_PLATFORM, useValue: this.platform },
    { provide: PUSH_STORAGE, useValue: this.storage },
    { provide: SwPush, useValue: this },
  ];

  private subscription(key: Uint8Array<ArrayBuffer>): PushSubscription {
    const endpoint = `https://fcm.googleapis.com/fcm/send/${++this.count}`;
    return {
      endpoint,
      options: { applicationServerKey: key.buffer, userVisibleOnly: true },
      toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh: 'p', auth: 'a' } }),
      unsubscribe: this.unsubscribe,
    } as unknown as PushSubscription;
  }
}
