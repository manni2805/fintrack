import { DOCUMENT, DestroyRef, ElementRef, Injector, afterNextRender, inject } from '@angular/core';
import { isFocusLost } from '../page-focus/page-focus';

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
 * If another button of the form has failed, pass it: the focus goes back there, whatever the fields
 * say.
 *
 * Pane marks its fields with `aria-invalid`. A `pn-field-group` has no such mark, so the template
 * sets `[attr.data-invalid]` next to the group's `[error]`.
 */
export function errorFocus(): (failed?: HTMLElement) => void {
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const document = inject(DOCUMENT);
  const injector = inject(Injector);
  const destroyRef = inject(DestroyRef);
  let waiting: MutationObserver | undefined;
  destroyRef.onDestroy(() => waiting?.disconnect());

  /**
   * A button that shows its loading state keeps it for a moment after the answer and is disabled
   * until then (`delayedLoading`). The user may have put the focus somewhere else by that time.
   */
  const focusButton = (button: HTMLElement | null) => {
    waiting?.disconnect();
    if (!button?.matches(':disabled')) return button?.focus();
    waiting = new MutationObserver(() => {
      if (button.matches(':disabled')) return;
      waiting?.disconnect();
      if (isFocusLost(document)) button.focus();
    });
    waiting.observe(button, { attributeFilter: ['disabled'] });
  };

  return (failed) => {
    if (destroyRef.destroyed) return;
    // After rendering: the errors show, and the button is enabled again.
    afterNextRender(
      () => {
        if (failed) return focusButton(failed);
        const problem = host.querySelector<HTMLElement>(PROBLEM);
        const target = problem?.matches(TAB_STOP)
          ? problem
          : problem?.querySelector<HTMLElement>(TAB_STOP);
        if (target) target.focus();
        else focusButton(host.querySelector<HTMLElement>('button[type="submit"]'));
        // The error of a group stands below its last control, so the whole group has to be in view.
        if (problem && problem !== target) problem.scrollIntoView?.({ block: 'nearest' });
      },
      { injector },
    );
  };
}
