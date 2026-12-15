import type { LayoutQuery } from '../app/core/layout/wide-layout';

/**
 * A `(min-width: 840px)` query whose result a test sets, as the browser reports a resize. Provide
 * it as `WIDE_LAYOUT_QUERY`. Used by specs only.
 */
export class FakeWideQuery implements LayoutQuery {
  private readonly listeners = new Set<() => void>();
  constructor(public matches: boolean) {}
  addEventListener(_: 'change', listener: () => void): void {
    this.listeners.add(listener);
  }
  removeEventListener(_: 'change', listener: () => void): void {
    this.listeners.delete(listener);
  }
  resize(wide: boolean): void {
    this.matches = wide;
    for (const listener of this.listeners) listener();
  }
}
