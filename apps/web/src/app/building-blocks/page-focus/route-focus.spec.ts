import { DOCUMENT } from '@angular/common';
import {
  Component,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, RouterLink, RouterOutlet, provideRouter } from '@angular/router';
import { PnSheetComponent } from '@manni2805/pane/sheet';
import { isFocusLost } from './page-focus';
import { TITLE_WAIT, provideRouteFocus } from './route-focus';

/** Data of the pages below that render something only once it has "loaded". */
const loaded = signal(false);

@Component({ template: '<h1>Goals</h1><button type="button">Add</button>' })
class GoalsPage {}

@Component({ template: '<h1>Accounts</h1>' })
class AccountsPage {}

/** Puts the focus on its row itself once rendered, as a list does after “Undo”. */
@Component({ template: '<h1>Transactions</h1><button type="button" #row>Row</button>' })
class PlacingPage {
  private readonly row = viewChild.required<ElementRef<HTMLElement>>('row');
  constructor() {
    afterNextRender(() => this.row().nativeElement.focus());
  }
}

/** Gives its row the focus after its data, if nothing else has it, as S08 does after Back from S05. */
@Component({
  template: `<h1>Transactions</h1>
    @if (loaded()) {
      <button type="button" #row>Opened row</button>
    }`,
})
class RestoringPage {
  protected readonly loaded = loaded;
  private readonly document = inject(DOCUMENT);
  private readonly row = viewChild<ElementRef<HTMLElement>>('row');
  constructor() {
    effect(() => {
      const row = this.row();
      if (row && isFocusLost(this.document)) row.nativeElement.focus();
    });
  }
}

/** Renders its title only with its data. */
@Component({
  template: `@if (loaded()) {
    <h1>Account</h1>
  }`,
})
class LatePage {
  protected readonly loaded = loaded;
}

@Component({ template: '<p>No title</p>' })
class UntitledPage {}

/** A sheet that a deep link opened; it would keep its own focus. */
@Component({
  imports: [PnSheetComponent],
  template: `<h1>Goal</h1>
    <pn-sheet title="Cycles" [open]="true" [autoFocus]="false"><p>Cycle 1</p></pn-sheet>`,
})
class SheetPage {}

/** The frame of the app: a tab bar outside the routed page. */
@Component({
  imports: [RouterLink, RouterOutlet],
  template: `<nav>
      <a routerLink="/goals">Goals</a>
      <a routerLink="/accounts">Accounts</a>
    </nav>
    <router-outlet />`,
})
class Frame {}

describe('provideRouteFocus', () => {
  let host: HTMLElement | undefined;

  beforeEach(() => loaded.set(false));
  afterEach(() => {
    vi.useRealTimers();
    host?.remove();
  });

  async function open(first = '/goals') {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'goals', component: GoalsPage },
          { path: 'accounts', component: AccountsPage },
          { path: 'placing', component: PlacingPage },
          { path: 'restoring', component: RestoringPage },
          { path: 'late', component: LatePage },
          { path: 'untitled', component: UntitledPage },
          { path: 'sheet', component: SheetPage },
        ]),
        provideRouteFocus(),
      ],
    });
    const fixture = TestBed.createComponent(Frame);
    const root = fixture.nativeElement as HTMLElement;
    host = root;
    document.body.append(root);
    const router = TestBed.inject(Router);
    await router.navigateByUrl(first);
    await fixture.whenStable();
    const tab = (name: string) =>
      [...root.querySelectorAll<HTMLElement>('nav a')].find((a) => a.textContent === name)!;
    return {
      root,
      tab,
      title: () => root.querySelector('h1'),
      go: async (url: string) => {
        await router.navigateByUrl(url);
        await fixture.whenStable();
      },
      settle: () => fixture.whenStable(),
      router,
    };
  }

  it('gives the title of the new page the focus after a tab of the tab bar', async () => {
    const { tab, title, settle } = await open();
    tab('Accounts').focus();
    tab('Accounts').click();
    await settle();
    expect(title()?.textContent).toBe('Accounts');
    expect(document.activeElement).toBe(title());
    // Reachable by script, but no stop of the Tab key.
    expect(title()?.tabIndex).toBe(-1);
  });

  it('gives the title the focus when the control that was clicked left with the old page', async () => {
    const { root, title, go } = await open();
    root.querySelector<HTMLElement>('button')?.focus();
    await go('/accounts');
    expect(document.activeElement).toBe(title());
  });

  it('does nothing on the first page of the app load', async () => {
    await open();
    expect(document.activeElement).toBe(document.body);
  });

  it('keeps the focus when only the query or the fragment changes', async () => {
    const { tab, go } = await open();
    tab('Goals').focus();
    await go('/goals?year=2026');
    expect(document.activeElement).toBe(tab('Goals'));
    await go('/goals?year=2026#cycles');
    expect(document.activeElement).toBe(tab('Goals'));
  });

  it('keeps the focus that the new page placed itself', async () => {
    const { root, tab, go } = await open();
    tab('Goals').focus();
    await go('/placing');
    expect(document.activeElement).toBe(root.querySelector('button'));
  });

  it('lets the new page place the focus after its data, over the title', async () => {
    const { root, tab, title, go, settle } = await open();
    tab('Goals').focus();
    await go('/restoring');
    expect(document.activeElement).toBe(title());
    loaded.set(true);
    await settle();
    expect(document.activeElement).toBe(root.querySelector('button'));
  });

  it('leaves the focus alone while a sheet is open', async () => {
    const { tab, go } = await open();
    tab('Goals').focus();
    await go('/sheet');
    expect(document.activeElement).toBe(tab('Goals'));
  });

  it('waits for a title that comes with the data of the page', async () => {
    const { tab, title, go, settle } = await open();
    tab('Goals').focus();
    await go('/late');
    expect(title()).toBeNull();
    loaded.set(true);
    await settle();
    expect(document.activeElement).toBe(title());
  });

  it('stops waiting for the title after two seconds', async () => {
    const { tab, title, router } = await open();
    vi.useFakeTimers();
    tab('Goals').focus();
    await router.navigateByUrl('/late');
    TestBed.tick();
    vi.advanceTimersByTime(TITLE_WAIT);
    loaded.set(true);
    TestBed.tick();
    expect(title()).not.toBeNull();
    expect(document.activeElement).toBe(tab('Goals'));
  });

  it('does nothing on a page without a title', async () => {
    const { tab, go } = await open();
    tab('Goals').focus();
    await go('/untitled');
    expect(document.activeElement).toBe(tab('Goals'));
  });
});
