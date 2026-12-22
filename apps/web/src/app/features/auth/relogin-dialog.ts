import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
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
import { EmptyFields, emptyErrors } from '../../building-blocks/error-focus/empty-fields';
import { ApiError } from '../../core/api/api-error';
import { type Message, errorMessage } from '../../core/api/error-message';
import { ReloginService } from '../../core/auth/relogin.service';
import { LanguageService } from '../../i18n/language.service';
import type { ReloginCodeStep } from './relogin-code-step';

/**
 * D02 · Sign in again (E5, ADR 0005): a `pn-dialog` over the page or sheet whose request answered
 * `401`. E-mail pre-filled and read-only, password, "Show password"; "Discard input" and "Sign in".
 * For an account with a second factor the dialog then shows `ReloginCodeStep` (ADR 0024). Escape
 * does not close it: closing would lose the input, so only "Discard input" does that, and not while
 * the dialog signs in. An action of `pn-dialog` cannot be disabled (Pane candidate), so it does
 * nothing then. The password lives in this component only and is cleared once it was right and when
 * the dialog closes. An empty one is not sent: it would count as a wrong one.
 *
 * The fields of either step are in one native `<form>` (Pane 3.20.0). Pane renders the actions
 * outside the content and as plain buttons, so "Sign in" and Enter in a field both ask the form to
 * submit (`requestSubmit()`), and its `submit` event is the only way in.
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
        <form
          #form
          class="ft-form ft-relogin-form"
          (submit)="onSubmit($event)"
          (keydown.enter)="submitOnEnter($event)"
        >
          <ng-container #codeHost />
          @if (!relogin.needsCode()) {
            <p class="t-subhead ft-muted">{{ t('auth.relogin.body') }}</p>
            <pn-text-field
              name="email"
              type="email"
              icon="mail"
              autocomplete="username"
              readonly
              [label]="t('auth.field.email')"
              [value]="email"
            />
            @let error = passwordError();
            <pn-text-field
              name="password"
              icon="lock"
              autocomplete="current-password"
              enterkeyhint="go"
              [type]="showPassword() ? 'text' : 'password'"
              [label]="t('auth.field.password')"
              [error]="error ? t(error.key, error.params) : undefined"
              [(value)]="password"
            />
            <p class="ft-visually-hidden" role="alert">
              {{ error ? t(error.key, error.params) : '' }}
            </p>
            <pn-checkbox name="showPassword" [(checked)]="showPassword">{{
              t('auth.field.showPassword')
            }}</pn-checkbox>
          }
        </form>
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
  protected readonly passwordError = signal<Message | null>(null);
  protected readonly formError = signal<Message | null>(null);
  private readonly form = viewChild<ElementRef<HTMLFormElement>>('form');
  private readonly codeHost = viewChild('codeHost', { read: ViewContainerRef });
  private readonly passwordField = viewChildren(PnTextField);
  private codeStep: ReloginCodeStep | null = null;
  private readonly empty = new EmptyFields();
  private busy = false;

  constructor() {
    // The password, whenever its step appears. One task later: the dialog first focuses its first
    // action.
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
      // The safe one first (Pane Dialog).
      {
        label: this.transloco.translate('auth.relogin.discard'),
        kind: 'default',
        onClick: () => this.discard(),
      },
      {
        label: this.transloco.translate('auth.signIn'),
        kind: 'primary',
        onClick: () => this.requestSubmit(),
      },
    ];
  });

  /** The form was submitted: "Sign in" of the step that is shown. */
  protected onSubmit(event: Event): void {
    event.preventDefault();
    void (this.codeStep ? this.codeStep.submit() : this.signIn());
  }

  /**
   * Enter in a text field submits. The browser does that by itself only with a submit button in the
   * form or a single text field, so this does it for both steps and stops the browser's own.
   */
  protected submitOnEnter(event: Event): void {
    const field = event.target;
    if (!(field instanceof HTMLInputElement) || field.type === 'checkbox') return;
    event.preventDefault();
    this.requestSubmit();
  }

  private requestSubmit(): void {
    this.form()?.nativeElement.requestSubmit();
  }

  private async signIn(): Promise<void> {
    if (this.busy) return;
    this.empty.clear();
    this.passwordError.set(null);
    this.formError.set(null);
    const password = this.password();
    // Already past the password when the code step could not be loaded: try only that again.
    const askPassword = !this.relogin.needsCode();
    const errors = askPassword ? emptyErrors({ password }) : {};
    if (this.empty.found(errors, (found) => this.showAtPassword(found['password']))) return;
    this.busy = true;
    try {
      if (askPassword) await this.relogin.signIn(password);
      this.reset();
      if (this.relogin.needsCode()) await this.showCodeStep();
    } catch (error) {
      if (error instanceof ApiError && error.code === ErrorCode.INVALID_CREDENTIALS) {
        this.showAtPassword(errorMessage(error));
      } else {
        this.formError.set(errorMessage(error));
      }
    } finally {
      this.busy = false;
    }
  }

  private showAtPassword(error: Message | undefined): void {
    this.passwordError.set(error ?? null);
    this.passwordField().at(-1)?.focus();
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
    if (this.busy || this.codeStep?.busy) return;
    this.reset();
    this.relogin.discard();
  }

  private reset(): void {
    this.empty.clear();
    this.password.set('');
    this.showPassword.set(false);
    this.passwordError.set(null);
    this.formError.set(null);
  }
}
