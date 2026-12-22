import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import type { RegistrationMode } from '@fintrack/shared';
import { ErrorCode } from '@fintrack/shared/error-code';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnCard } from '@manni2805/pane/card';
import { PnIcon } from '@manni2805/pane/icon';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnRadioGroup } from '@manni2805/pane/radio-group';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { PnToast } from '@manni2805/pane/toast';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { OfflineBanner } from '../../building-blocks/offline-banner/offline-banner';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import { AdminService } from '../../core/admin/admin.service';
import {
  type ApiError,
  SessionOverError,
  hasErrorCode,
  toApiError,
} from '../../core/api/api-error';
import { type Message, errorMessage } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { SignInFlow } from '../../core/auth/sign-in-flow';
import { Connectivity } from '../../core/network/connectivity';
import { LanguageService } from '../../i18n/language.service';

const MODES: readonly RegistrationMode[] = ['open', 'invite', 'closed'];

const POINTS = [
  { name: 'users', icon: 'users' },
  { name: 'status', icon: 'server' },
  { name: 'privacy', icon: 'eye-off' },
] as const;

/**
 * A08 · You are the administrator (`/setup/done`): once after A00, or after A07 if a second factor is
 * required. It says what the role means and lets the administrator choose who can create an account,
 * the same setting as S33 (ADR 0010).
 *
 * The choice is saved at once. If that fails, the old one is back and “Not saved” offers to try again;
 * “Continue” works in any case. That the page is due is known in memory only (`SignInFlow`).
 */
@Component({
  selector: 'ft-setup-done-page',
  imports: [
    OfflineBanner,
    PnBanner,
    PnButton,
    PnCard,
    PnIcon,
    PnList,
    PnListRow,
    PnRadioGroup,
    PnSectionHeader,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="ft-auth" *transloco="let t">
      <pn-icon class="ft-setup-done-icon" name="sliders" [size]="32" />
      <h1 class="t-large-title">{{ t('auth.setupDone.title') }}</h1>
      <p class="t-body">{{ t('auth.setupDone.intro') }}</p>
      <pn-list>
        @for (point of points; track point.name) {
          <pn-list-row class="ft-row-sub-wrap" [icon]="point.icon">
            <span pnTitle class="ft-row-title-wrap">{{
              t('auth.setupDone.' + point.name + '.title')
            }}</span>
            <span pnSubtitle>{{ t('auth.setupDone.' + point.name + '.text') }}</span>
          </pn-list-row>
        }
      </pn-list>
      @if (!online()) {
        <ft-offline-banner hintId="ft-setup-done-offline" />
      }
      @if (failure(); as failed) {
        <pn-banner
          tone="danger"
          [title]="t('error.notSaved.title')"
          [action]="online() ? { label: t('common.retry'), onClick: retry } : undefined"
        >
          {{ t(failed.message.key, failed.message.params) }}
        </pn-banner>
      }
      <section>
        <pn-section-header [title]="t('admin.registration.who')" />
        <pn-card>
          <pn-radio-group
            [label]="t('admin.registration.who')"
            [options]="modes()"
            [value]="shown()"
            [disabled]="saving() !== null || !online()"
            [attr.aria-describedby]="online() ? null : 'ft-setup-done-offline'"
            (valueChange)="choose($event)"
          />
        </pn-card>
        <p class="ft-section-hint t-footnote">{{ t('auth.setupDone.later') }}</p>
      </section>
      <button pnButton variant="filled" size="lg" block type="button" (click)="continue()">
        {{ t('auth.setupDone.continue') }}
      </button>
    </main>
  `,
})
export class SetupDonePage {
  private readonly admin = inject(AdminService);
  private readonly session = inject(SessionService);
  private readonly flow = inject(SignInFlow);
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
  private readonly focus = inject(PageFocus);
  private readonly focusAgain = errorFocus();
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  protected readonly online = inject(Connectivity).online;
  protected readonly points = POINTS;

  /** What is stored; at first what the configuration said at the start of the app. */
  private readonly mode = signal(this.session.config()?.registrationMode ?? 'invite');
  protected readonly saving = signal<RegistrationMode | null>(null);
  /** With the change that is being saved. */
  protected readonly shown = computed(() => this.saving() ?? this.mode());
  protected readonly failure = signal<{ mode: RegistrationMode; message: Message } | null>(null);

  protected readonly modes = computed(() => {
    this.language.lang();
    return MODES.map((mode) => ({
      value: mode,
      label: this.transloco.translate<string>(`admin.registration.mode.${mode}`),
    }));
  });

  constructor() {
    this.flow.administratorKnows();
  }

  protected continue(): void {
    void this.flow.next();
  }

  protected choose(value: string | undefined): void {
    const mode = MODES.find((one) => one === value);
    if (mode) void this.save(mode);
  }

  protected readonly retry = (): void => {
    const failed = this.failure();
    if (failed) void this.save(failed.mode);
  };

  private async save(mode: RegistrationMode): Promise<void> {
    if (this.saving() !== null || !this.online() || mode === this.mode()) return;
    const pressed = this.document.activeElement;
    this.saving.set(mode);
    this.failure.set(null);
    try {
      await this.settle(mode);
    } finally {
      this.saving.set(null);
      // Back to what was pressed, which could not keep the focus; if it is gone, to the title.
      if (pressed instanceof HTMLElement && pressed.isConnected) this.focusAgain(pressed);
      this.focus.keep();
    }
  }

  private async settle(mode: RegistrationMode): Promise<void> {
    let error: ApiError | null = null;
    try {
      this.mode.set(
        (await this.admin.updateRegistration({ registrationMode: mode })).registrationMode,
      );
    } catch (thrown) {
      error = toApiError(thrown);
    }
    // Somebody else is here now, or nobody.
    if (error instanceof SessionOverError) return;
    // The answer was lost: what is true?
    if (error?.code === null) {
      const now = await this.admin.registration().catch(() => null);
      if (now) this.mode.set(now.registrationMode);
      if (this.mode() === mode) error = null;
    }
    if (error === null) {
      void this.session.refreshConfig();
      this.toast.show(this.transloco.translate('admin.registration.saved'), { tone: 'success' });
      return;
    }
    const message = hasErrorCode(error, ErrorCode.UNAUTHENTICATED)
      ? { key: 'admin.user.signedInAgain', params: {} }
      : errorMessage(error);
    this.failure.set({ mode, message });
    if (this.destroyRef.destroyed) {
      const title = this.transloco.translate<string>('error.notSaved.title');
      const text = this.transloco.translate<string>(message.key, message.params);
      this.toast.show(`${title}: ${text}`, { tone: 'danger' });
    }
  }
}
