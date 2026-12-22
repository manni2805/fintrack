import { DOCUMENT, DestroyRef, Injectable, effect, inject, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { CLOCK } from '../clock';
import { Connectivity } from '../network/connectivity';
import { HOME_URL, SessionService } from './session.service';

/** The time between two checks, longer each time; the last one stays. */
const WAIT_MS = [2_000, 5_000, 10_000, 20_000, 30_000];
/** A page that opens right after a check without an answer does not ask again. */
const RECENT_MS = 2_000;

/**
 * Asks for FinTrack again after it could not be reached (ADR 0028): when the network returns, when the
 * app comes back to the foreground, when a page opens or an answer arrives, and in between from time
 * to time while the app is visible. The question is always who is signed in, so nothing else is read
 * or shown before that is known:
 *
 * - the same user: FinTrack counts as reachable again, and the pages read their data;
 * - the session of a user who was read from the device is over: the sign-in page opens;
 * - another user: the start page opens for them.
 */
@Injectable({ providedIn: 'root' })
export class Reconnect {
  private readonly document = inject(DOCUMENT);
  private readonly connectivity = inject(Connectivity);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly now = inject(CLOCK);
  private running: Promise<boolean> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;
  private failedAt = 0;

  constructor() {
    const { network, reachable, answered } = this.connectivity;
    // Without a network there is nobody to ask; its return is a reason to do so at once.
    let hadNetwork = network();
    effect(() => {
      const wanted = network() && !reachable();
      const returned = network() && !hadNetwork;
      hadNetwork = network();
      clearTimeout(this.timer);
      if (reachable()) this.failures = 0;
      if (wanted) untracked(() => (returned ? void this.ask() : this.schedule()));
    });
    const subscription = answered.subscribe(() => {
      // Nobody is signed in: there is nobody to ask about.
      if (this.session.user()) void this.ask();
      else this.connectivity.reached();
    });
    const visible = () => {
      if (this.isVisible()) void this.check();
    };
    this.document.addEventListener('visibilitychange', visible);
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.timer);
      subscription.unsubscribe();
      this.document.removeEventListener('visibilitychange', visible);
    });
  }

  /** Whether FinTrack can be reached; asks it if it could not be a moment ago. */
  check(): Promise<boolean> {
    if (this.connectivity.reachable()) return Promise.resolve(true);
    if (!this.running) {
      const elapsed = this.now().getTime() - this.failedAt;
      const recent = elapsed >= 0 && elapsed < RECENT_MS;
      if (recent || !this.connectivity.network()) return Promise.resolve(false);
    }
    return this.ask();
  }

  private ask(): Promise<boolean> {
    this.running ??= this.confirm().finally(() => (this.running = null));
    return this.running;
  }

  private async confirm(): Promise<boolean> {
    clearTimeout(this.timer);
    const result = await this.session.confirm();
    if (result === 'silent') {
      this.failures++;
      this.failedAt = this.now().getTime();
      this.schedule();
      return false;
    }
    this.connectivity.reached();
    if (result === 'ended') await this.router.navigateByUrl('/login');
    if (result === 'other-user') await this.router.navigateByUrl(HOME_URL);
    return true;
  }

  private schedule(): void {
    clearTimeout(this.timer);
    if (!this.connectivity.network()) return;
    const wait = WAIT_MS[Math.min(this.failures, WAIT_MS.length - 1)];
    this.timer = setTimeout(() => {
      if (this.isVisible()) void this.ask();
      else this.schedule();
    }, wait);
  }

  private isVisible(): boolean {
    return this.document.visibilityState === 'visible';
  }
}
