import { DOCUMENT, DestroyRef, Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { SwPush } from '@angular/service-worker';
import { SessionService } from '../auth/session.service';
import { PUSH_URLS, SignInFlow } from '../auth/sign-in-flow';
import { isOverlayOpen } from '../overlay';
import { UnsavedInput } from '../routing/unsaved-input';

/** The service worker tells all windows of a tap; the one it brings to the front is there by then. */
const TO_THE_FRONT_MS = 3000;

/**
 * A tap on a Web Push notification while FinTrack is open (ADR 0031). The service worker only brings a
 * window to the front, and this opens the page there with the router, so nothing is loaded again.
 *
 * It stays where it is while a sheet, a dialog or a page has input that would be lost, and outside the
 * signed-in frame; the bell shows what is new. During the sign-in the page follows after it.
 * If no window was open, the service worker has opened the page itself.
 */
@Injectable({ providedIn: 'root' })
export class PushTap {
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly session = inject(SessionService);
  private readonly flow = inject(SignInFlow);
  private readonly unsaved = inject(UnsavedInput);
  private stopWaiting = (): void => undefined;

  constructor() {
    const taps = inject(SwPush, { optional: true })?.notificationClicks.subscribe((tap) => {
      const url = pathOf(tap);
      if (url) this.whenInFront(() => this.open(url));
    });
    inject(DestroyRef).onDestroy(() => {
      taps?.unsubscribe();
      this.stopWaiting();
    });
  }

  private whenInFront(open: () => void): void {
    this.stopWaiting();
    if (this.document.visibilityState === 'visible') return open();
    const visible = () => {
      if (this.document.visibilityState !== 'visible') return;
      this.stopWaiting();
      open();
    };
    const timer = setTimeout(() => this.stopWaiting(), TO_THE_FRONT_MS);
    this.document.addEventListener('visibilitychange', visible);
    this.stopWaiting = () => {
      clearTimeout(timer);
      this.document.removeEventListener('visibilitychange', visible);
    };
  }

  private open(url: string): void {
    // A window that is just starting has its address already.
    if (!this.router.navigated) return;
    if (!this.session.user()) return this.flow.interrupted(url);
    const inFrame = this.router.routerState.snapshot.root.firstChild?.routeConfig?.path === '';
    if (!inFrame || isOverlayOpen(this.document) || this.unsaved.any()) return;
    void this.router.navigateByUrl(url);
  }
}

/** The page a notification leads to; `null` for everything but the pages of Web Push. */
function pathOf(tap: unknown): string | null {
  const path = (tap as { notification?: { data?: { path?: unknown } } } | null)?.notification?.data
    ?.path;
  return PUSH_URLS.find((url) => url === path) ?? null;
}
