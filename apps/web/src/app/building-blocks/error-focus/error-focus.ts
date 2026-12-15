import { DestroyRef, ElementRef, Injector, afterNextRender, inject } from '@angular/core';

/** A field with an error, or a group of controls that the template marks with `data-invalid`. */
const PROBLEM = '[aria-invalid="true"], [data-invalid]';
/** What the Tab key reaches; a group with a roving tab stop has exactly one of these. */
const TAB_STOP = ':is(input, select, textarea, button):not(:disabled, [tabindex="-1"])';

/**
 * Returns a function for a form to call after a failed submit, once its errors are set: it moves
 * the focus to the first field with an error, which also scrolls it into view. Without one, only
 * the error above the button is left, so the focus goes back to the submit button, which loses it
 * while it is disabled. Call `errorFocus()` in an injection context of the form's component.
 *
 * Pane marks its fields with `aria-invalid`. A `pn-field-group` has no such mark, so the template
 * sets `[attr.data-invalid]` next to the group's `[error]`.
 */
export function errorFocus(): () => void {
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const injector = inject(Injector);
  const destroyRef = inject(DestroyRef);
  return () => {
    if (destroyRef.destroyed) return;
    // After rendering: the errors show, and the button is enabled again.
    afterNextRender(
      () => {
        const problem = host.querySelector<HTMLElement>(PROBLEM);
        const target = problem?.matches(TAB_STOP)
          ? problem
          : (problem?.querySelector<HTMLElement>(TAB_STOP) ??
            host.querySelector<HTMLElement>('button[type="submit"]'));
        target?.focus();
        // The error of a group stands below its last control, so the whole group has to be in view.
        if (problem && problem !== target) problem.scrollIntoView?.({ block: 'nearest' });
      },
      { injector },
    );
  };
}
