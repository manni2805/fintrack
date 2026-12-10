import { DOCUMENT, InjectionToken, inject } from '@angular/core';

/** The part of a `MediaQueryList` the app needs. */
export interface LayoutQuery {
  readonly matches: boolean;
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
}

/**
 * `(min-width: 840px)` – Pane's `breakpoint-lg`, from which `pn-app-shell` shows the sidebar
 * instead of the tab bar (Pane AppShell; the same media query as Pane's `components.css`).
 * `undefined` where the browser cannot tell: the app then assumes the phone layout.
 */
export const WIDE_LAYOUT_QUERY = new InjectionToken<LayoutQuery | undefined>('WIDE_LAYOUT_QUERY', {
  providedIn: 'root',
  factory: () => inject(DOCUMENT).defaultView?.matchMedia?.('(min-width: 840px)'),
});
