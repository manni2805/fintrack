import { DOCUMENT, DestroyRef, Injectable, inject, signal } from '@angular/core';

/** What Chromium sends when it could install the app; no TypeScript library declares it. */
export interface BeforeInstallPromptEvent extends Event {
  /** Opens the dialog of the browser: once per event, and only right after a click. */
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * Keeps the `beforeinstallprompt` of the browser until someone wants to install FinTrack (B28). It
 * may come before the sign-in and is not repeated, so the app creates this at its start; everything
 * else about the installation loads later (`Install`).
 */
@Injectable({ providedIn: 'root' })
export class InstallPrompt {
  private readonly kept = signal<BeforeInstallPromptEvent | null>(null);

  readonly available = this.kept.asReadonly();

  constructor() {
    const window = inject(DOCUMENT).defaultView;
    const keep = (event: Event) => {
      // Without this Chromium on Android shows a bar of its own.
      event.preventDefault();
      this.kept.set(event as BeforeInstallPromptEvent);
    };
    const installed = () => this.kept.set(null);
    window?.addEventListener('beforeinstallprompt', keep);
    window?.addEventListener('appinstalled', installed);
    inject(DestroyRef).onDestroy(() => {
      window?.removeEventListener('beforeinstallprompt', keep);
      window?.removeEventListener('appinstalled', installed);
    });
  }

  /** Hands the prompt out for its one use. */
  take(): BeforeInstallPromptEvent | null {
    const event = this.kept();
    this.kept.set(null);
    return event;
  }
}
