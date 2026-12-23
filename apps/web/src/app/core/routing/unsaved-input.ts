import { DestroyRef, Injectable, type Signal, inject } from '@angular/core';

/**
 * Whether the page that is open has input that is not saved. Sheets and dialogs do not report theirs:
 * `isOverlayOpen` tells about them.
 */
@Injectable({ providedIn: 'root' })
export class UnsavedInput {
  private readonly sources = new Set<Signal<boolean>>();

  /** For a component, from its constructor: counts `unsaved` until the component is gone. */
  watch(unsaved: Signal<boolean>): void {
    this.sources.add(unsaved);
    inject(DestroyRef).onDestroy(() => this.sources.delete(unsaved));
  }

  any(): boolean {
    return [...this.sources].some((unsaved) => unsaved());
  }
}
