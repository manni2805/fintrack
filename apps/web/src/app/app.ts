import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { PnToaster } from '@manni2805/pane/toaster';
import { ToastAnnouncer } from './building-blocks/toast-announcer/toast-announcer';
import { ForegroundRefresh } from './core/auth/foreground-refresh';
import { Reconnect } from './core/auth/reconnect';
import { ReloginService } from './core/auth/relogin.service';
import { SessionService } from './core/auth/session.service';
import { WideLayout } from './core/layout/wide-layout';
import { PushTap } from './core/push/push-tap';
import { AppUpdate } from './core/update/app-update';
import { ReloginDialog } from './features/auth/relogin-dialog';

/** The tab bar floats above the home indicator of a phone, so the toasts have to do so as well. */
const ABOVE_TAB_BAR =
  'calc(var(--size-tabbar) + var(--space-6) + env(safe-area-inset-bottom, 0px))';

/**
 * Root component: the routed page, the re-login dialog D02 (E5) over everything, and the one
 * toaster of the app.
 *
 * D02 is deferred, so it stays out of the initial bundle: its chunk is fetched when the browser is
 * idle (the service worker keeps it with the app) and the dialog is rendered once a session expires.
 * The toaster is deferred for the same reason, but fetched right after the first render and not when
 * idle: a toast waits for it in Pane's `PnToast` service only as long as it would be shown.
 * The live region around `ft-toast-announcer` is not deferred: it must be there before its text.
 *
 * Pane's Toast doc lifts the toaster by `size-tabbar` + `space-6` only while a `TabBar` lies
 * underneath: the shell's tab bar, shown while signed in and below 840 px. From 840 px the sidebar
 * replaces the tab bar and the toaster keeps Pane's own distance from the bottom edge (brand book:
 * from 840 px "Dialog and Toast stay as they are").
 */
@Component({
  selector: 'ft-root',
  imports: [PnToaster, ReloginDialog, RouterOutlet, ToastAnnouncer],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
})
export class App {
  private readonly session = inject(SessionService);
  protected readonly relogin = inject(ReloginService);
  private readonly wide = inject(WideLayout).wide;

  constructor() {
    // Listens for the app coming back to the foreground.
    inject(ForegroundRefresh);
    // Asks for FinTrack again after it could not be reached.
    inject(Reconnect);
    // Hears from the service worker that a new version is ready, whichever page is open.
    inject(AppUpdate);
    // Opens the page of a tapped notification.
    inject(PushTap);
  }

  protected readonly toasterBottom = computed(() =>
    this.session.user() && !this.wide() ? ABOVE_TAB_BAR : undefined,
  );
}
