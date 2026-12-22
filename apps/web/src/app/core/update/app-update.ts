import { DOCUMENT, DestroyRef, Injectable, InjectionToken, inject, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { CLOCK } from '../clock';
import { isOverlayOpen } from '../overlay';

/** Loads the page again. Tests replace it. */
export const RELOAD = new InjectionToken<() => void>('RELOAD', {
  providedIn: 'root',
  factory: () => {
    const document = inject(DOCUMENT);
    return () => document.location.reload();
  },
});

/** Whether a page belongs to the signed-in frame, which shows the message about a new version. */
export const SHOWS_UPDATES = new InjectionToken<boolean>('SHOWS_UPDATES');

/** The service worker looks for a new version at every start; an open app does so this often. */
const INTERVAL_MS = 60 * 60_000;

/**
 * What the service worker says about the version of the app: a new one is on the device and starts
 * with the next load of the page (`ready`), or files of the running one are gone from the device and
 * from the server, so that the app cannot go on (`broken`).
 *
 * An installed app stays open for days, so it also looks for a new version when it comes back to the
 * foreground. It never loads the page again by itself: only `reload()` does, from the button of
 * `ft-update-banner`, and not while a sheet or a dialog is open.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdate {
  private readonly document = inject(DOCUMENT);
  private readonly clock = inject(CLOCK);
  private readonly loadAgain = inject(RELOAD);
  private readonly updates = inject(SwUpdate, { optional: true });
  private readonly found = signal<'ready' | 'broken' | null>(null);
  private lastCheck = this.clock().getTime();

  readonly state = this.found.asReadonly();

  constructor() {
    const updates = this.updates;
    // Without a service worker (development, some private windows) every load has the newest version.
    if (!updates?.isEnabled) return;
    const versions = updates.versionUpdates.subscribe(({ type }) => {
      if (type === 'VERSION_READY' && this.found() !== 'broken') this.found.set('ready');
    });
    const broken = updates.unrecoverable.subscribe(() => this.found.set('broken'));
    const visible = () => {
      if (this.document.visibilityState === 'visible' && this.due()) this.check(updates);
    };
    this.document.addEventListener('visibilitychange', visible);
    inject(DestroyRef).onDestroy(() => {
      versions.unsubscribe();
      broken.unsubscribe();
      this.document.removeEventListener('visibilitychange', visible);
    });
  }

  /** The new version starts by itself the next time the app is opened. */
  later(): void {
    if (this.found() === 'ready') this.found.set(null);
  }

  reload(): void {
    if (!isOverlayOpen(this.document)) this.loadAgain();
  }

  private due(): boolean {
    const elapsed = this.clock().getTime() - this.lastCheck;
    // Negative after the device's clock was set back.
    return elapsed < 0 || elapsed >= INTERVAL_MS;
  }

  private check(updates: SwUpdate): void {
    this.lastCheck = this.clock().getTime();
    // Without a connection it fails; the next time is soon enough.
    updates.checkForUpdate().catch(() => undefined);
  }
}
