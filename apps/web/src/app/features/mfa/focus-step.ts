import { DestroyRef, afterNextRender, inject } from '@angular/core';

/**
 * Moves the focus to the first field or the heading of a step once it is on the page, so keyboard
 * and screen reader continue there. One task later than the rendering: a sheet that opens with the
 * step first moves the focus in by itself and remembers where it has to go back to. Call it in an
 * injection context.
 */
export function focusStep(target: () => { focus(): void } | undefined): void {
  let destroyed = false;
  inject(DestroyRef).onDestroy(() => (destroyed = true));
  afterNextRender(() =>
    setTimeout(() => {
      if (!destroyed) target()?.focus();
    }),
  );
}
