import { DOCUMENT } from '@angular/common';
import { Injectable, Injector, afterNextRender, inject } from '@angular/core';

/** The title of a page (`ft-page-header`). */
const TITLE = 'h1, [role="heading"][aria-level="1"]';

/** Whether the focus is nowhere, or on something that cannot have it: disabled or leaving. */
export function isFocusLost({ activeElement, body }: Document): boolean {
  return !activeElement || activeElement === body || activeElement.matches(':disabled, [inert] *');
}

/**
 * Keeps the focus on the page after an action whose control is gone: a menu item whose page was
 * left, or the action of a toast. Without it the next Tab would start at the top of the document, and
 * a screen reader would say nothing about where the user is.
 */
@Injectable({ providedIn: 'root' })
export class PageFocus {
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);

  /** If the focus is lost once the page has rendered, its title gets it. */
  keep(): void {
    afterNextRender(
      () => {
        if (!isFocusLost(this.document)) return;
        const title = this.document.querySelector<HTMLElement>(TITLE);
        if (!title) return;
        // Can be focused from here, but is no stop of the Tab key.
        title.tabIndex = -1;
        title.focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
  }
}
