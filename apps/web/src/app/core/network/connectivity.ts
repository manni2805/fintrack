import { DOCUMENT, DestroyRef, Injectable, inject, signal } from '@angular/core';

/**
 * Whether the browser has a network connection (`navigator.onLine` and its events). Offline is
 * read-only (ADR 0014): pages before sign-in show why they cannot work, sheets disable their
 * primary action.
 */
@Injectable({ providedIn: 'root' })
export class Connectivity {
  private readonly window = inject(DOCUMENT).defaultView;
  private readonly state = signal(this.window?.navigator.onLine ?? true);

  readonly online = this.state.asReadonly();

  constructor() {
    const update = () => this.state.set(this.window?.navigator.onLine ?? true);
    this.window?.addEventListener('online', update);
    this.window?.addEventListener('offline', update);
    inject(DestroyRef).onDestroy(() => {
      this.window?.removeEventListener('online', update);
      this.window?.removeEventListener('offline', update);
    });
  }
}
