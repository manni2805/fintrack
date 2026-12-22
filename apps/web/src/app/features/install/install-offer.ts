import {
  DOCUMENT,
  Injectable,
  InjectionToken,
  type Signal,
  effect,
  inject,
  untracked,
} from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { PnSheet } from '@manni2805/pane/sheet';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import { ReloginService } from '../../core/auth/relogin.service';
import { CLOCK } from '../../core/clock';
import { Install } from '../../core/install/install';
import { isOverlayOpen } from '../../core/overlay';
import { InstallSheet } from './install-sheet';

/**
 * `localStorage` key of the offer to install FinTrack: the time in milliseconds from which it may
 * come again, or `never`. For this device only and not personal data.
 */
export const INSTALL_STORAGE_KEY = 'fintrack-install-offer';

/** The device storage for it, or `undefined` where the browser blocks it. */
export const INSTALL_STORAGE = new InjectionToken<Storage | undefined>('INSTALL_STORAGE', {
  providedIn: 'root',
  factory: () => {
    try {
      return inject(DOCUMENT).defaultView?.localStorage;
    } catch {
      return undefined;
    }
  },
});

/** The overview is there first, then the offer. */
export const OFFER_DELAY = new InjectionToken<number>('OFFER_DELAY', {
  providedIn: 'root',
  factory: () => 1500,
});

const PAUSE_MS = 14 * 24 * 60 * 60_000;

/**
 * Offers to install FinTrack with B28: by itself on the overview, and at any time from S16.
 *
 * By itself only where the browser can install it, once, and after “Later” again in 14 days. Showing
 * the sheet already counts as “Later”, so closing the app does not bring it back at the next start.
 * It never comes on top of a sheet, a dialog or D02; it then waits for the next visit of the
 * overview. If the device cannot remember the answer, FinTrack does not ask.
 */
@Injectable({ providedIn: 'root' })
export class InstallOffer {
  private readonly document = inject(DOCUMENT);
  private readonly storage = inject(INSTALL_STORAGE);
  private readonly delay = inject(OFFER_DELAY);
  private readonly clock = inject(CLOCK);
  private readonly install = inject(Install);
  private readonly relogin = inject(ReloginService);
  private readonly sheet = inject(PnSheet);
  private readonly transloco = inject(TranslocoService);
  private readonly focus = inject(PageFocus);

  /** Offers it while `here` is true; for the shell, in its constructor. */
  watch(here: Signal<boolean>): void {
    effect((onCleanup) => {
      if (!here() || !this.install.way() || !untracked(() => this.isDue())) return;
      const timer = setTimeout(() => this.offer(), this.delay);
      onCleanup(() => clearTimeout(timer));
    });
  }

  /** Opens B28. */
  async open(): Promise<void> {
    const done = await this.sheet.open<boolean>(
      InstallSheet,
      {},
      { title: this.transloco.translate('install.title') },
    ).closed;
    if (done) this.remember('never');
    // The row in S16 may be gone, as the browser allows one use of its prompt.
    this.focus.keep();
  }

  private offer(): void {
    const busy =
      this.document.visibilityState === 'hidden' ||
      this.relogin.open() ||
      isOverlayOpen(this.document);
    if (busy || !this.remember(String(this.clock().getTime() + PAUSE_MS))) return;
    void this.open();
  }

  private isDue(): boolean {
    let stored: string | null | undefined;
    try {
      stored = this.storage?.getItem(INSTALL_STORAGE_KEY);
    } catch {
      return false;
    }
    if (stored === 'never') return false;
    const wait = Number(stored ?? 0) - this.clock().getTime();
    // Further away than the pause: the clock of the device was wrong when it was stored.
    return !(wait > 0 && wait <= PAUSE_MS);
  }

  private remember(value: string): boolean {
    try {
      this.storage?.setItem(INSTALL_STORAGE_KEY, value);
      return this.storage !== undefined;
    } catch {
      return false;
    }
  }
}
