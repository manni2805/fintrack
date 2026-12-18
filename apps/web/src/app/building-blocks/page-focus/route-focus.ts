import { DOCUMENT } from '@angular/common';
import {
  DestroyRef,
  type EnvironmentProviders,
  Injectable,
  Injector,
  afterEveryRender,
  inject,
  provideEnvironmentInitializer,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { TITLE, focusTitle, isFocusLost } from './page-focus';

/** How long a new page may take to render its title, in milliseconds; then the focus stays where it is. */
export const TITLE_WAIT = 2000;

/** The panel of an open sheet or dialog, wherever Pane puts it: Pane gives it the focus and takes it back. */
const MODAL = ':is(.pn-sheet, .pn-dialog)[aria-modal="true"]';

/** The path of a URL, without its query and fragment. */
function pathOf(url: string): string {
  return url.split(/[?#]/, 1)[0] ?? url;
}

/**
 * The page the router shows: the element of the innermost `router-outlet`, which Angular inserts
 * right after the outlet. An outlet inside another one comes later in the document.
 */
export function routedPage(document: Document): Element | null {
  const outlets = document.querySelectorAll('router-outlet');
  return outlets[outlets.length - 1]?.nextElementSibling ?? null;
}

/**
 * Whether the title of a page that has just opened may take the focus: never while a sheet or a
 * dialog is open, and only while the focus is lost or still outside the page – on the tab bar, the
 * sidebar, `<body>`. A place inside the page was chosen by the page.
 */
export function mayFocusTitle(document: Document, page: Element | null): boolean {
  if (document.querySelector(MODAL)) return false;
  return isFocusLost(document) || !page?.contains(document.activeElement);
}

/**
 * Route focus (`_foundations.md` → Accessibility): after a navigation to another path, the title
 * of the new page gets the focus once it has rendered, so a screen reader says where the user is
 * and Tab goes on from the top of the page. Not on the first page of the app load, and not when
 * only the query or the fragment changes (filters, year pickers). A page that renders its title
 * only with its data gets it then, within `TITLE_WAIT`.
 */
@Injectable({ providedIn: 'root' })
export class RouteFocus {
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  /** The path of the page shown; `null` until the first navigation has ended. */
  private path: string | null = null;
  /** Stops waiting for the title of the last page. */
  private stopWaiting: (() => void) | null = null;

  constructor() {
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(({ urlAfterRedirects }) => this.ended(urlAfterRedirects));
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  private ended(url: string): void {
    const previous = this.path;
    this.path = pathOf(url);
    if (previous !== null && previous !== this.path) this.focusTitle();
  }

  /** On every render until the page has its title, at most `TITLE_WAIT`. */
  private focusTitle(): void {
    this.stop();
    const render = afterEveryRender(
      () => {
        const page = routedPage(this.document);
        if (!mayFocusTitle(this.document, page)) return this.stop();
        const title = page?.querySelector<HTMLElement>(TITLE);
        if (!title) return;
        this.stop();
        focusTitle(title);
      },
      { injector: this.injector },
    );
    const timer = setTimeout(() => this.stop(), TITLE_WAIT);
    this.stopWaiting = () => {
      render.destroy();
      clearTimeout(timer);
    };
  }

  private stop(): void {
    this.stopWaiting?.();
    this.stopWaiting = null;
  }
}

/** Starts the route focus with the app. */
export function provideRouteFocus(): EnvironmentProviders {
  return provideEnvironmentInitializer(() => void inject(RouteFocus));
}
