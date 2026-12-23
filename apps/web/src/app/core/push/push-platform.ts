import { DOCUMENT, InjectionToken, inject } from '@angular/core';
import { SwPush } from '@angular/service-worker';

/** What the browser offers for Web Push. */
export interface PushPlatform {
  permission(): NotificationPermission;
  /** Opens the question of the browser; only right after a tap. */
  ask(): Promise<NotificationPermission>;
  /** The subscription of this browser, if it has one; does not wait for a service worker. */
  existing(): Promise<PushSubscription | null>;
  /** Resolves once the service worker of the app is active. */
  manager(): Promise<PushManager>;
}

/**
 * `null` where Web Push cannot work: a browser without it, a tab of Safari on an iPhone, a page that
 * is not served over `https`, and a development build, which has no service worker.
 */
export const PUSH_PLATFORM = new InjectionToken<PushPlatform | null>('PUSH_PLATFORM', {
  providedIn: 'root',
  factory: () => {
    const window = inject(DOCUMENT).defaultView;
    const enabled = inject(SwPush, { optional: true })?.isEnabled === true;
    if (!enabled || !window || !('PushManager' in window) || !('Notification' in window)) {
      return null;
    }
    const { serviceWorker } = window.navigator;
    return {
      permission: () => Notification.permission,
      ask: () => Notification.requestPermission(),
      existing: async () =>
        (await (await serviceWorker.getRegistration())?.pushManager.getSubscription()) ?? null,
      manager: async () => (await serviceWorker.ready).pushManager,
    };
  },
});
