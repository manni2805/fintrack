import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { PnToaster } from '@manni2805/pane';
import { SessionService } from './core/auth/session.service';

/**
 * Root component: the routed page and the one toaster of the app – above the tab bar while
 * signed in (the shell's tab bar shows below 840 px).
 */
@Component({
  selector: 'ft-root',
  imports: [PnToaster, RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
})
export class App {
  private readonly session = inject(SessionService);
  protected readonly toasterBottom = computed(() =>
    this.session.user() ? 'calc(var(--size-tabbar) + var(--space-6))' : undefined,
  );
}
