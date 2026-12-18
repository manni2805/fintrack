import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LEVEL_1, provideTestApp, settle, textOf } from '../../../testing/test-app';
import { FakeWideQuery } from '../../../testing/wide-layout';
import { WIDE_LAYOUT_QUERY } from '../../core/layout/wide-layout';
import { PageHeader } from './page-header';

@Component({
  imports: [PageHeader],
  template: `<ft-page-header
    [title]="title()"
    [large]="large()"
    [back]="back()"
    (navigate)="events.push('back')"
  />`,
})
class Host {
  readonly title = signal('Profile');
  readonly large = signal(false);
  readonly back = signal(true);
  readonly events: string[] = [];
}

@Component({
  imports: [PageHeader],
  template: `<ft-page-header title="Household"
    ><span pnTrailing data-action>Menu</span></ft-page-header
  >`,
})
class WithActions {}

@Component({
  imports: [PageHeader],
  template: `<ft-page-header large title="Accounts"
    ><span pnSubtitle data-household>Private</span><span pnTrailing data-action>Add</span>
  </ft-page-header>`,
})
class TabRoot {}

@Component({
  imports: [PageHeader],
  template: `<ft-page-header inSidebar title="Household"
    ><span pnTrailing data-action>Menu</span></ft-page-header
  >`,
})
class SidebarPage {}

describe('PageHeader', () => {
  let scrollY = 0;
  // The window's own scrollY, put back afterwards: other specs may run in the same window.
  const original = Object.getOwnPropertyDescriptor(window, 'scrollY');

  beforeEach(() => {
    scrollY = 0;
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollY });
    TestBed.configureTestingModule({ imports: [Host, WithActions], providers: provideTestApp() });
  });

  afterEach(() => {
    if (original) Object.defineProperty(window, 'scrollY', original);
    else Reflect.deleteProperty(window, 'scrollY');
  });

  const render = async (change: (host: Host) => void = () => undefined) => {
    const fixture = TestBed.createComponent(Host);
    change(fixture.componentInstance);
    fixture.detectChanges();
    await settle();
    await fixture.whenStable();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  };

  const scrollTo = async (fixture: { whenStable(): Promise<unknown> }, y: number) => {
    scrollY = y;
    window.dispatchEvent(new Event('scroll'));
    await fixture.whenStable();
  };

  /** Level-1 headings that assistive technology can reach (not inside a hidden bar). */
  const exposedHeadings = (root: HTMLElement) =>
    [...root.querySelectorAll(LEVEL_1)].filter((h) => h.closest('[aria-hidden="true"]') === null);

  describe('tab root (large)', () => {
    it('shows the large title without a bar surface and keeps the compact bar hidden at the top', async () => {
      const { root } = await render((h) => {
        h.title.set('More');
        h.large.set(true);
      });
      const large = root.querySelector('.ft-bar-large pn-nav-bar');
      expect(large?.classList).toContain('pn-nav-largemode');
      const overlay = root.querySelector<HTMLElement>('.ft-bar-overlay');
      expect(overlay?.classList).toContain('ft-bar-hidden');
      expect(overlay?.getAttribute('aria-hidden')).toBe('true');
      expect(overlay?.inert).toBe(true);
      const headings = exposedHeadings(root);
      expect(headings).toHaveLength(1);
      expect(textOf(headings[0])).toBe('More');
    });

    it('fades the compact bar in after 44 px of scrolling, still with one page heading', async () => {
      const { fixture, root } = await render((h) => {
        h.title.set('More');
        h.large.set(true);
      });
      await scrollTo(fixture, 30);
      expect(root.querySelector('.ft-bar-overlay')?.classList).toContain('ft-bar-hidden');
      await scrollTo(fixture, 60);
      const overlay = root.querySelector<HTMLElement>('.ft-bar-overlay');
      expect(overlay?.classList).not.toContain('ft-bar-hidden');
      expect(overlay?.hasAttribute('aria-hidden')).toBe(false);
      expect(overlay?.inert).toBe(false);
      expect(textOf(overlay?.querySelector('.pn-nav-title'))).toBe('More');
      // The compact bar repeats the title without being a second heading.
      expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    });
  });

  it('shows the household link below the large title and the actions next to it, once', async () => {
    const fixture = TestBed.createComponent(TabRoot);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    for (const slot of ['[data-household]', '[data-action]']) {
      const shown = root.querySelectorAll(slot);
      expect(shown).toHaveLength(1);
      expect(shown[0]?.closest('.ft-bar-large')).not.toBeNull();
    }
  });

  describe('page of the sidebar (inSidebar)', () => {
    it('is a tab root with its actions from 840 px and a sub-page below, also after a resize', async () => {
      const wide = new FakeWideQuery(true);
      TestBed.overrideProvider(WIDE_LAYOUT_QUERY, { useValue: wide });
      const fixture = TestBed.createComponent(SidebarPage);
      const root = fixture.nativeElement as HTMLElement;
      const back = () => root.querySelector('button[aria-label="Back"]');
      const action = () => [...root.querySelectorAll('[data-action]')];
      await fixture.whenStable();
      for (let round = 0; round < 2; round++) {
        expect(textOf(root.querySelector('.ft-bar-large h1'))).toBe('Household');
        expect(back()).toBeNull();
        expect(action()).toHaveLength(1);
        expect(action()[0]?.closest('.ft-bar-large')).not.toBeNull();

        wide.resize(false);
        await fixture.whenStable();
        expect(root.querySelector('.ft-bar-large')).toBeNull();
        expect(back()).not.toBeNull();
        expect(action()).toHaveLength(1);
        expect(action()[0]?.closest('.ft-bar')).not.toBeNull();

        wide.resize(true);
        await fixture.whenStable();
      }
    });
  });

  describe('sub-page', () => {
    it('opens the tooltip of Back below the button: above it is the edge of the window', async () => {
      const fixture = TestBed.createComponent(Host);
      await fixture.whenStable();
      const back = (fixture.nativeElement as HTMLElement).querySelector('pn-tooltip');
      expect(back?.classList).toContain('pn-tip-bottom');
    });

    it('starts without a bar surface and gets it after 24 px of scrolling', async () => {
      const { fixture, root } = await render();
      const bar = root.querySelector('.ft-bar');
      expect(bar?.classList).toContain('ft-bar-flat');
      expect(root.querySelector('.ft-bar-overlay')).toBeNull();
      await scrollTo(fixture, 30);
      expect(bar?.classList).not.toContain('ft-bar-flat');
      await scrollTo(fixture, 0);
      expect(bar?.classList).toContain('ft-bar-flat');
    });

    it('has the title as the only page heading and a Back button that emits navigate', async () => {
      const { fixture, root } = await render();
      const headings = exposedHeadings(root);
      expect(headings).toHaveLength(1);
      expect(textOf(headings[0])).toBe('Profile');
      root.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click();
      expect(fixture.componentInstance.events).toEqual(['back']);
    });

    it('puts the actions of the page on the right of the bar (pnTrailing)', async () => {
      const fixture = TestBed.createComponent(WithActions);
      fixture.detectChanges();
      await fixture.whenStable();
      const root = fixture.nativeElement as HTMLElement;
      const trailing = root.querySelector('.pn-nav [data-action]');
      expect(trailing?.closest('pn-nav-bar')).not.toBeNull();
      expect(textOf(trailing)).toBe('Menu');
    });

    it('leaves out the Back button when back is false', async () => {
      const { root } = await render((h) => h.back.set(false));
      expect(root.querySelector('button')).toBeNull();
    });
  });
});
