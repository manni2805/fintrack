import { DOCUMENT, DestroyRef, Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { type Observable, Subject } from 'rxjs';
import { RunningWrites } from '../api/running-writes';
import { CLOCK } from '../clock';
import { Connectivity } from '../network/connectivity';
import { ReloginService } from './relogin.service';
import { HOME_URL, SessionService } from './session.service';

/** Switching between apps or tabs must not cause a request every time. */
const INTERVAL_MS = 5 * 60_000;

/**
 * Reads the session again when the app comes back to the foreground, so a role or a switch that an
 * admin changed meanwhile applies without a refused request (ADR 0011). At most once in five
 * minutes, and only while signed in and online.
 *
 * It works quietly: a failure changes nothing, and only an expired session shows, as for any other
 * read (D02). It keeps out of the way of D02 and of writes; an answer that a write has overtaken is
 * dropped, as it may be older than what the write changed.
 *
 * `returned` tells others who read something again with the same throttle (the unread count of the
 * bell, ADR 0026); they read it next to the session, not after it.
 */
@Injectable({ providedIn: 'root' })
export class ForegroundRefresh {
  private readonly document = inject(DOCUMENT);
  private readonly clock = inject(CLOCK);
  private readonly online = inject(Connectivity).online;
  private readonly writes = inject(RunningWrites);
  private readonly relogin = inject(ReloginService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly returnedSubject = new Subject<void>();
  /** The app reads the session when it starts. */
  private lastRead = this.clock().getTime();

  /** Emits when the app is back in the foreground and reads the session again. */
  readonly returned: Observable<void> = this.returnedSubject.asObservable();

  constructor() {
    const changed = () => {
      if (this.document.visibilityState === 'visible' && this.due()) void this.read();
    };
    this.document.addEventListener('visibilitychange', changed);
    inject(DestroyRef).onDestroy(() =>
      this.document.removeEventListener('visibilitychange', changed),
    );
  }

  private due(): boolean {
    if (!this.session.user() || !this.online()) return false;
    if (this.relogin.open() || this.writes.any) return false;
    const elapsed = this.clock().getTime() - this.lastRead;
    // Negative after the device's clock was set back.
    return elapsed < 0 || elapsed >= INTERVAL_MS;
  }

  private async read(): Promise<void> {
    this.lastRead = this.clock().getTime();
    const userId = this.session.user()?.id;
    const started = this.writes.started;
    this.returnedSubject.next();
    try {
      await this.session.refresh(() => this.writes.started === started);
    } catch {
      return; // The next time, or the next refused request, reads it again.
    }
    // Another user signed in in another tab: the page shows data of the previous one.
    const now = this.session.user()?.id;
    if (now !== undefined && now !== userId) await this.router.navigateByUrl(HOME_URL);
  }
}
