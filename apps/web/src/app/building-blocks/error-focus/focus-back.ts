import { DOCUMENT, inject } from '@angular/core';
import { PageFocus, isFocusLost } from '../page-focus/page-focus';
import { errorFocus } from './error-focus';

/**
 * Returns a function for a page to call after an action that ran without a form, with what had the
 * focus when it began. That control could not keep the focus while it was disabled, so it gets it back;
 * if it is gone, the title of the page does. Whoever has put the focus somewhere else meanwhile, for
 * example into a sheet, keeps it there. Call `focusBack()` in an injection context of the component.
 */
export function focusBack(): (pressed: Element | null) => void {
  const document = inject(DOCUMENT);
  const page = inject(PageFocus);
  const again = errorFocus();
  return (pressed) => {
    const lost = isFocusLost(document);
    if (lost && pressed instanceof HTMLElement && pressed.isConnected) again(pressed);
    page.keep();
  };
}
