import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { PnToaster } from '@manni2805/pane/toaster';
import { ReloginService } from './core/auth/relogin.service';
import { SessionService } from './core/auth/session.service';
import { WIDE_LAYOUT_QUERY } from './core/layout/wide-layout';
import { ReloginDialog } from './features/auth/relogin-dialog';

/**
 * Root component: the routed page, the re-login dialog D02 (E5) over everything, and the one
 * toaster of the app.
 *
 * D02 is deferred, so it stays out of the initial bundle: its chunk is fetched when the browser is
 * idle (the service worker keeps it with the app) and the dialog is rendered once a session expires.
 * The toaster is deferred until the browser is idle for the same reason; a toast shown before that
 * waits in Pane's `PnToast` service.
 *
 * Pane's Toast doc lifts the toaster by `size-tabbar` + `space-6` only while a `TabBar` lies
 * underneath: the shell's tab bar, shown while signed in and below 840 px. From 840 px the sidebar
 * replaces the tab bar and the toaster keeps Pane's own distance from the bottom edge (brand book:
 * from 840 px "Dialog and Toast stay as they are").
 */
@Component({
  selector: 'ft-root',
  imports: [PnToaster, ReloginDialog, RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
})
export class App {
  private readonly session = inject(SessionService);
  protected readonly relogin = inject(ReloginService);
  private readonly wideQuery = inject(WIDE_LAYOUT_QUERY);
  private readonly wide = signal(this.wideQuery?.matches ?? false);

  protected readonly toasterBottom = computed(() =>
    this.session.user() && !this.wide() ? 'calc(var(--size-tabbar) + var(--space-6))' : undefined,
  );

  constructor() {
    const onChange = () => this.wide.set(this.wideQuery?.matches ?? false);
    this.wideQuery?.addEventListener('change', onChange);
    inject(DestroyRef).onDestroy(() => this.wideQuery?.removeEventListener('change', onChange));
  }
}
