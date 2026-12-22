import { type ComponentFixture, DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { PnToast, PnToaster } from '@manni2805/pane';
import { http, me, provideTestApp, startSession, textOf } from '../testing/test-app';
import { FakeWideQuery } from '../testing/wide-layout';
import { App } from './app';
import { ReloginService } from './core/auth/relogin.service';
import { CLOCK } from './core/clock';
import { WIDE_LAYOUT_QUERY } from './core/layout/wide-layout';

describe('App', () => {
  let wide: FakeWideQuery;

  beforeEach(() => {
    wide = new FakeWideQuery(false);
    TestBed.configureTestingModule({
      providers: [...provideTestApp(), { provide: WIDE_LAYOUT_QUERY, useValue: wide }],
    });
  });

  /** The toaster is fetched right after the first render. */
  const toaster = (fixture: ComponentFixture<App>) =>
    vi.waitFor(async () => {
      await fixture.whenStable();
      expect((fixture.nativeElement as HTMLElement).querySelector('pn-toaster')).not.toBeNull();
    });

  const render = async () => {
    const fixture = TestBed.createComponent(App);
    await toaster(fixture);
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

  it('has the live region for toasts from the first render, before the toaster is loaded', () => {
    TestBed.configureTestingModule({ deferBlockBehavior: DeferBlockBehavior.Manual });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('pn-toaster')).toBeNull();
    const region = element.querySelector('.ft-visually-hidden[role="status"]');
    expect(region?.getAttribute('aria-live')).toBe('polite');
    expect(region?.textContent.trim()).toBe('');
  });

  it('shows and announces a toast from before the toaster was loaded', async () => {
    TestBed.inject(PnToast).show('Saved early', { tone: 'success' });
    const fixture = TestBed.createComponent(App);
    await toaster(fixture);
    const region = (fixture.nativeElement as HTMLElement).querySelector('[role="status"]');
    await vi.waitFor(() => {
      expect(textOf(document.body.querySelector('.pn-toaster'))).toContain('Saved early');
      expect(textOf(region)).toBe('Saved early');
    });
  });

  it('reads the rights again when it comes back to the foreground after a while', async () => {
    let now = Date.now();
    TestBed.overrideProvider(CLOCK, { useValue: () => new Date(now) });
    await startSession({}, me({}, 'en'));
    await render();
    now += 10 * 60_000;
    document.dispatchEvent(new Event('visibilitychange'));
    http().expectOne('/api/auth/me').flush(me({}, 'en'));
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
    // The tab bar itself keeps clear of the home indicator (Pane AppShell), so the toasts do as well.
    const ABOVE_TAB_BAR =
      'calc(var(--size-tabbar) + var(--space-6) + env(safe-area-inset-bottom, 0px))';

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
