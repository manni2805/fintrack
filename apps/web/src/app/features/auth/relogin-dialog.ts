import {
  ChangeDetectionStrategy,
  Component,
  ViewContainerRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { ErrorCode } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnCheckbox } from '@manni2805/pane/checkbox';
import { type PnDialogAction, PnDialogComponent } from '@manni2805/pane/dialog';
import { PnTextField } from '@manni2805/pane/text-field';
import { ApiError } from '../../core/api/api-error';
import { type Message, errorMessage } from '../../core/api/error-message';
import { ReloginService } from '../../core/auth/relogin.service';
import { LanguageService } from '../../i18n/language.service';
import type { ReloginCodeStep } from './relogin-code-step';

/**
 * D02 · Sign in again (E5, ADR 0005): a `pn-dialog` over the page or sheet whose request answered
 * `401`. E-mail pre-filled and read-only, password, "Show password"; "Sign in" and "Discard".
 * For an account with a second factor the dialog then shows `ReloginCodeStep` (ADR 0024). Escape
 * does not close it: closing would lose the input, so only "Discard" does that. The
 * password lives in this component only and is cleared once it was right and when the
 * dialog closes.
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
        <ng-container #codeHost />
        @if (!relogin.needsCode()) {
          <div class="ft-form ft-relogin-form">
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
          </div>
        }
        @if (formError(); as error) {
          <pn-banner tone="danger">{{ t(error.key, error.params) }}</pn-banner>
        }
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
  private readonly codeHost = viewChild('codeHost', { read: ViewContainerRef });
  private readonly passwordField = viewChildren(PnTextField);
  private codeStep: ReloginCodeStep | null = null;
  private busy = false;

  constructor() {
    // The password, whenever its step appears. One task later: the dialog first focuses "Sign in".
    effect(() => {
      const password = this.passwordField().at(-1);
      if (password) setTimeout(() => password.focus());
    });
  }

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
        onClick: () => void this.submit(),
      },
      {
        label: this.transloco.translate('auth.relogin.discard'),
        kind: 'default',
        onClick: () => this.discard(),
      },
    ];
  });

  /** "Sign in" of the step that is shown. */
  protected submit(): Promise<void> {
    return this.codeStep ? this.codeStep.submit() : this.signIn();
  }

  protected async signIn(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.passwordError.set(false);
    this.formError.set(null);
    try {
      // Already past the password when the code step could not be loaded: try only that again.
      if (!this.relogin.needsCode()) await this.relogin.signIn(this.password());
      this.reset();
      if (this.relogin.needsCode()) await this.showCodeStep();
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

  /** Loaded on demand: only accounts with a second factor need it. */
  private async showCodeStep(): Promise<void> {
    const { ReloginCodeStep } = await import('./relogin-code-step');
    const step = this.codeHost()?.createComponent(ReloginCodeStep);
    if (!step) return;
    this.codeStep = step.instance;
    step.onDestroy(() => (this.codeStep = null));
    step.instance.expired.subscribe((error) => {
      step.destroy();
      this.formError.set(errorMessage(error));
    });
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
