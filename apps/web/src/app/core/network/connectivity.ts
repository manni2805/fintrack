import { DOCUMENT, DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { type Observable, Subject } from 'rxjs';

/**
 * Whether FinTrack can be reached. Offline is read-only (ADR 0014): pages before sign-in show why they
 * cannot work, sheets disable their primary action.
 *
 * `online` needs both: a network (`navigator.onLine` and its events) and a FinTrack that answers.
 * Many people run it at home, so a network without FinTrack is as common as no network. The
 * interceptor reports a read that got no answer (`lost()`) and any answer that comes while FinTrack
 * counts as unreachable (`heard()`); it counts as reachable again only once `Reconnect` has checked
 * who is signed in (`reached()`).
 */
@Injectable({ providedIn: 'root' })
export class Connectivity {
  private readonly window = inject(DOCUMENT).defaultView;
  private readonly networkState = signal(this.window?.navigator.onLine ?? true);
  private readonly reachableState = signal(true);
  private readonly heardSubject = new Subject<void>();
  private readonly returnedSubject = new Subject<void>();

  /** The device has a network. */
  readonly network = this.networkState.asReadonly();
  /** FinTrack answered the last time it was asked. */
  readonly reachable = this.reachableState.asReadonly();
  readonly online = computed(() => this.network() && this.reachable());
  /** An answer arrived while FinTrack counted as unreachable. */
  readonly answered: Observable<void> = this.heardSubject.asObservable();
  /** FinTrack is reachable again: what was read meanwhile may come from the device (`readAgain()`). */
  readonly returned: Observable<void> = this.returnedSubject.asObservable();

  constructor() {
    const update = () => this.networkState.set(this.window?.navigator.onLine ?? true);
    this.window?.addEventListener('online', update);
    this.window?.addEventListener('offline', update);
    inject(DestroyRef).onDestroy(() => {
      this.window?.removeEventListener('online', update);
      this.window?.removeEventListener('offline', update);
    });
  }

  lost(): void {
    this.reachableState.set(false);
  }

  heard(): void {
    if (!this.reachable()) this.heardSubject.next();
  }

  reached(): void {
    if (this.reachable()) return;
    this.reachableState.set(true);
    this.returnedSubject.next();
  }
}
