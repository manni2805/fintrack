import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { PnToaster } from '@manni2805/pane';
import { http, me, provideTestApp, startSession } from '../testing/test-app';
import { App } from './app';
import { type LayoutQuery, WIDE_LAYOUT_QUERY } from './core/layout/wide-layout';

/** A `(min-width: 840px)` query whose result a test sets, as the browser reports a resize. */
class FakeWideQuery implements LayoutQuery {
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

describe('App', () => {
  let wide: FakeWideQuery;

  beforeEach(() => {
    wide = new FakeWideQuery(false);
    TestBed.configureTestingModule({
      providers: [...provideTestApp(), { provide: WIDE_LAYOUT_QUERY, useValue: wide }],
    });
  });

  const render = async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const toasterBottom = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      return (
        fixture.debugElement.query(By.directive(PnToaster)).componentInstance as PnToaster
      ).bottom();
    };
    return { element: fixture.nativeElement as HTMLElement, toasterBottom };
  };

  it('hosts the routed page, the re-login dialog and one toaster', async () => {
    const { element } = await render();
    expect(element.querySelector('router-outlet')).not.toBeNull();
    expect(element.querySelectorAll('pn-toaster')).toHaveLength(1);
    expect(element.querySelector('ft-relogin-dialog')).not.toBeNull();
    http().verify();
  });

  it("injects no <style> element, so the CSP can stay style-src 'self' (ADR 0021)", async () => {
    const before = document.querySelectorAll('style').length;
    await render();
    expect(document.querySelectorAll('style').length).toBe(before);
  });

  describe('toaster position (Pane Toast: above a TabBar only)', () => {
    const ABOVE_TAB_BAR = 'calc(var(--size-tabbar) + var(--space-6))';

    it("keeps Pane's own distance while nobody is signed in", async () => {
      await startSession({}, null);
      const { toasterBottom } = await render();
      expect(await toasterBottom()).toBeUndefined();
    });

    it('lifts the toasts above the tab bar below 840 px', async () => {
      await startSession({}, me());
      const { toasterBottom } = await render();
      expect(await toasterBottom()).toBe(ABOVE_TAB_BAR);
    });

    it("keeps Pane's own distance from 840 px, where the sidebar replaces the tab bar", async () => {
      wide.matches = true;
      await startSession({}, me());
      const { toasterBottom } = await render();
      expect(await toasterBottom()).toBeUndefined();
    });

    it('follows the window across 840 px', async () => {
      await startSession({}, me());
      const { toasterBottom } = await render();
      wide.resize(true);
      expect(await toasterBottom()).toBeUndefined();
      wide.resize(false);
      expect(await toasterBottom()).toBe(ABOVE_TAB_BAR);
    });
  });
});
