import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ErrorCode } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import {
  type PnDialogAction,
  PnBanner,
  PnCheckbox,
  PnDialogComponent,
  PnTextField,
} from '@manni2805/pane';
import { ApiError } from '../../core/api/api-error';
import { type Message, errorMessage } from '../../core/api/error-message';
import { ReloginService } from '../../core/auth/relogin.service';
import { LanguageService } from '../../i18n/language.service';

/**
 * D02 · Sign in again (E5, ADR 0005): a `pn-dialog` over the page or sheet whose request answered
 * `401`. E-mail pre-filled and read-only, password, "Show password"; "Sign in" and "Discard".
 * Escape does not close it: closing would lose the input, so only "Discard" does that. The
 * password lives in this component only and is cleared when the dialog closes.
 */
@Component({
  selector: 'ft-relogin-dialog',
  imports: [PnBanner, PnCheckbox, PnDialogComponent, PnTextField, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (relogin.email(); as email) {
      <pn-dialog
        class="ft-relogin"
        [open]="true"
        [title]="title()"
        [actions]="actions()"
        *transloco="let t"
      >
        <div class="ft-form">
          <p class="t-body">{{ t('auth.relogin.body') }}</p>
          <pn-text-field
            name="email"
            type="email"
            autocomplete="username"
            readonly
            [label]="t('auth.field.email')"
            [value]="email"
          />
          <pn-text-field
            name="password"
            autocomplete="current-password"
            enterkeyhint="go"
            [type]="showPassword() ? 'text' : 'password'"
            [label]="t('auth.field.password')"
            [error]="passwordError() ? t('errors.code.INVALID_CREDENTIALS') : undefined"
            [(value)]="password"
            (keydown.enter)="signIn()"
          />
          <pn-checkbox name="showPassword" [(checked)]="showPassword">{{
            t('auth.field.showPassword')
          }}</pn-checkbox>
          @if (formError(); as error) {
            <pn-banner tone="danger">{{ t(error.key, error.params) }}</pn-banner>
          }
        </div>
      </pn-dialog>
    }
  `,
})
export class ReloginDialog {
  protected readonly relogin = inject(ReloginService);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);

  protected readonly password = signal('');
  protected readonly showPassword = signal(false);
  protected readonly passwordError = signal(false);
  protected readonly formError = signal<Message | null>(null);
  private busy = false;

  protected readonly title = computed(() => {
    this.language.lang();
    return this.transloco.translate('auth.relogin.title');
  });

  protected readonly actions = computed<PnDialogAction[]>(() => {
    this.language.lang();
    return [
      {
        label: this.transloco.translate('auth.signIn'),
        kind: 'primary',
        onClick: () => void this.signIn(),
      },
      {
        label: this.transloco.translate('auth.relogin.discard'),
        kind: 'default',
        onClick: () => this.discard(),
      },
    ];
  });

  protected async signIn(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.passwordError.set(false);
    this.formError.set(null);
    try {
      await this.relogin.signIn(this.password());
      this.reset();
    } catch (error) {
      if (error instanceof ApiError && error.code === ErrorCode.INVALID_CREDENTIALS) {
        this.passwordError.set(true);
      } else {
        this.formError.set(errorMessage(error));
      }
    } finally {
      this.busy = false;
    }
  }

  private discard(): void {
    this.reset();
    this.relogin.discard();
  }

  private reset(): void {
    this.password.set('');
    this.showPassword.set(false);
    this.passwordError.set(false);
    this.formError.set(null);
  }
}
