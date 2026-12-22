import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { SessionService } from '../../core/auth/session.service';
import { SignInFlow } from '../../core/auth/sign-in-flow';

/** Shown when `GET /api/config` failed at start: the API or the network is down. */
@Component({
  selector: 'ft-unavailable-page',
  imports: [PnButton, PnEmptyState, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="ft-auth" *transloco="let t">
      <h1 class="t-large-title">{{ t('app.name') }}</h1>
      <pn-empty-state icon="wifi-off" [title]="t('auth.unavailable.title')">
        {{ t('auth.unavailable.body') }}
        <button pnButton pnAction variant="tinted" [loading]="busy()" (click)="retry()">
          {{ t('auth.unavailable.retry') }}
        </button>
      </pn-empty-state>
    </main>
  `,
})
export class UnavailablePage {
  private readonly session = inject(SessionService);
  private readonly flow = inject(SignInFlow);
  protected readonly busy = signal(false);

  protected async retry(): Promise<void> {
    this.busy.set(true);
    await this.session.restart();
    this.busy.set(false);
    if (!this.session.unavailable()) await this.flow.next();
  }
}
