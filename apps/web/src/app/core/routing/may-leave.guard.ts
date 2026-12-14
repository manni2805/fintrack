import type { CanDeactivateFn } from '@angular/router';

/** A page that may have something to ask before it is left, e.g. recovery codes not saved yet. */
export interface AsksBeforeLeaving {
  mayLeave(): boolean | Promise<boolean>;
}

export const mayLeaveGuard: CanDeactivateFn<AsksBeforeLeaving> = (page) => page.mayLeave();
