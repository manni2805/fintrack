import { DOCUMENT, DestroyRef, Injectable, InjectionToken, inject, signal } from '@angular/core';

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

/** Whether the app shows the sidebar instead of the tab bar; follows the window's width. */
@Injectable({ providedIn: 'root' })
export class WideLayout {
  private readonly query = inject(WIDE_LAYOUT_QUERY);
  private readonly state = signal(this.query?.matches ?? false);

  readonly wide = this.state.asReadonly();

  constructor() {
    const onChange = () => this.state.set(this.query?.matches ?? false);
    this.query?.addEventListener('change', onChange);
    inject(DestroyRef).onDestroy(() => this.query?.removeEventListener('change', onChange));
  }
}
