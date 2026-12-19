import { DOCUMENT } from '@angular/common';
import { Injectable, Injector, afterNextRender, inject } from '@angular/core';

/** The title of a page (`ft-page-header`). */
export const TITLE = 'h1, [role="heading"][aria-level="1"]';

/**
 * Whether the focus is nowhere, on something that cannot have it (disabled or leaving), or on the
 * title of the page: the title only holds the focus in place of something better, so a page that
 * puts the focus back on a row after its data may take it from there.
 */
export function isFocusLost({ activeElement, body }: Document): boolean {
  return (
    !activeElement ||
    activeElement === body ||
    activeElement.matches(`:disabled, [inert] *, ${TITLE}`)
  );
}

/** Gives the title the focus without scrolling; it can be focused from here, but is no stop of the Tab key. */
export function focusTitle(title: HTMLElement): void {
  title.tabIndex = -1;
  title.focus({ preventScroll: true });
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
        if (title) focusTitle(title);
      },
      { injector: this.injector },
    );
  }
}
