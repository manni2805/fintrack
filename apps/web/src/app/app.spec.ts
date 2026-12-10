import { TestBed } from '@angular/core/testing';
import { http, provideTestApp } from '../testing/test-app';
import { App } from './app';

describe('App', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));

  const render = async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  };

  it('hosts the routed page, the re-login dialog and one toaster', async () => {
    const element = await render();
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
});
