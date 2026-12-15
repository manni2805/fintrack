import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { PnToast, PnToaster } from '@manni2805/pane';
import { http, me, provideTestApp, startSession, textOf } from '../testing/test-app';
import { App } from './app';
import { ReloginService } from './core/auth/relogin.service';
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

  /** The toaster comes when the browser is idle. */
  const idle = (fixture: ComponentFixture<App>) =>
    vi.waitFor(async () => {
      await fixture.whenStable();
      expect((fixture.nativeElement as HTMLElement).querySelector('pn-toaster')).not.toBeNull();
    });

  const render = async () => {
    const fixture = TestBed.createComponent(App);
    await idle(fixture);
    const toasterBottom = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      return (
        fixture.debugElement.query(By.directive(PnToaster)).componentInstance as PnToaster
      ).bottom();
    };
    return { element: fixture.nativeElement as HTMLElement, toasterBottom };
  };

  it('hosts the routed page and one toaster', async () => {
    const { element } = await render();
    expect(element.querySelector('router-outlet')).not.toBeNull();
    expect(element.querySelectorAll('pn-toaster')).toHaveLength(1);
    http().verify();
  });

  it('loads the toaster when idle (not in the initial bundle) and keeps an earlier toast', async () => {
    TestBed.inject(PnToast).show('Saved early', { tone: 'success' });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('pn-toaster')).toBeNull();
    await idle(fixture);
    await vi.waitFor(() =>
      expect(textOf(document.body.querySelector('.pn-toaster'))).toContain('Saved early'),
    );
  });

  it('loads the re-login dialog only when a session expires (not in the initial bundle)', async () => {
    await startSession({}, me({}, 'en'));
    const fixture = TestBed.createComponent(App);
    document.body.append(fixture.nativeElement as HTMLElement);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('ft-relogin-dialog')).toBeNull();

    void TestBed.inject(ReloginService).handle();
    await vi.waitFor(async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      expect(textOf(document.body.querySelector('.pn-dialog'))).toContain('Please sign in again');
    });
    expect(element.querySelector('ft-relogin-dialog')).not.toBeNull();
    element.remove();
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
