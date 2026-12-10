import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnEmptyState } from '@manni2805/pane';
import { PageHeader } from '../../building-blocks/page-header/page-header';

/**
 * A04 · Forgot password. Without mail (ADR 0001) the instance admin creates a reset link with the
 * CLI, so the page only says whom to ask. The request form by mail (`POST
 * /api/auth/password/forgot`) comes with the mail slice; until then the page looks the same when
 * SMTP is configured.
 */
@Component({
  selector: 'ft-forgot-password-page',
  imports: [PageHeader, PnEmptyState, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="ft-auth" *transloco="let t">
      <ft-page-header [title]="t('auth.forgot.title')" (navigate)="back()" />
      <pn-empty-state icon="lock" [title]="t('auth.forgot.noMailTitle')">
        {{ t('auth.forgot.noMail') }}
      </pn-empty-state>
    </main>
  `,
})
export class ForgotPasswordPage {
  private readonly router = inject(Router);

  protected back(): void {
    void this.router.navigateByUrl('/login');
  }
}
