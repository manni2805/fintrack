import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import type {
  AdminInvitation,
  AdminRegistration,
  AdminRegistrationUpdateRequest,
  RegistrationMode,
} from '@fintrack/shared';
import { ErrorCode } from '@fintrack/shared/error-code';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnCard } from '@manni2805/pane/card';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnRadioGroup } from '@manni2805/pane/radio-group';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { PnSwitch } from '@manni2805/pane/switch';
import { PnToast } from '@manni2805/pane/toast';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { AdminService } from '../../core/admin/admin.service';
import {
  type ApiError,
  SessionOverError,
  hasErrorCode,
  toApiError,
} from '../../core/api/api-error';
import { type Message, errorMessage } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { FormatService } from '../../core/format/format.service';
import { Connectivity } from '../../core/network/connectivity';
import { LanguageService } from '../../i18n/language.service';
import { NotificationBell } from '../notifications/notification-bell';
import { AdminRead } from './admin-read';
import { AdminState } from './admin-state';
import { CreateInvitationSheet } from './create-invitation-sheet';
import { OpenInvitationSheet } from './open-invitation-sheet';

const MODES: readonly RegistrationMode[] = ['open', 'invite', 'closed'];

/** What S33 reads. */
interface SignUp {
  settings: AdminRegistration;
  invitations: AdminInvitation[];
}

/**
 * S33 · Sign-up (`/admin/registration`): who can create an account on this FinTrack, and the open
 * invitations to it (ADR 0010).
 *
 * Mode and switch are saved at once, one change at a time: until the answer is here the page shows the
 * new value and neither can be changed. If it fails, the old value is back and “Not saved” with “Retry”
 * stands at the top; nothing is sent again by itself. After a lost answer the page reads what is true.
 */
@Component({
  selector: 'ft-registration-page',
  imports: [
    AdminState,
    CreateInvitationSheet,
    NotificationBell,
    OpenInvitationSheet,
    PageHeader,
    PnBanner,
    PnButton,
    PnCard,
    PnEmptyState,
    PnIconGroup,
    PnList,
    PnListRow,
    PnRadioGroup,
    PnSectionHeader,
    PnSwitch,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header [title]="t('admin.registration.title')" (navigate)="toAdmin()">
        <pn-icon-group pnTrailing [label]="t('admin.registration.title')">
          <ft-notification-bell />
        </pn-icon-group>
      </ft-page-header>
      <div class="ft-page">
        <ft-admin-state
          height="320"
          hintId="ft-registration-offline"
          [read]="read"
          (back)="toAdmin()"
        >
          @if (shown(); as settings) {
            @if (problem(); as failed) {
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
                  [value]="settings.registrationMode"
                  [disabled]="busy() || !online()"
                  [attr.aria-describedby]="online() ? null : 'ft-registration-offline'"
                  (valueChange)="chooseMode($event)"
                />
              </pn-card>
            </section>
            @let closed = settings.registrationMode === 'closed';
            @if (!closed || invitations().length > 0) {
              <section class="ft-stack">
                <pn-section-header [title]="t('admin.invitations.title')" />
                @if (closed) {
                  <pn-banner tone="info">{{ t('admin.invitations.closed') }}</pn-banner>
                }
                @if (invitations().length > 0) {
                  <pn-list>
                    @for (invitation of invitations(); track invitation.id) {
                      <pn-list-row
                        icon="mail"
                        chevron
                        [subtitle]="
                          t('household.invitation.validUntil', {
                            date: format.date(invitation.expiresAt),
                          })
                        "
                        (click)="show(invitation)"
                      >
                        <span pnTitle class="ft-row-title-wrap ft-long-name">{{
                          invitation.note ?? t('admin.invitations.noNote')
                        }}</span>
                      </pn-list-row>
                    }
                  </pn-list>
                } @else {
                  <pn-empty-state icon="mail" [title]="t('admin.invitations.none.title')">
                    {{ t('admin.invitations.none.body') }}
                  </pn-empty-state>
                }
                @if (!closed) {
                  <button
                    pnButton
                    variant="tinted"
                    size="lg"
                    block
                    icon="plus"
                    type="button"
                    aria-haspopup="dialog"
                    [disabled]="!online()"
                    [attr.aria-describedby]="online() ? null : 'ft-registration-offline'"
                    (click)="creating.set(true)"
                  >
                    {{ t('admin.invite.title') }}
                  </button>
                }
              </section>
            }
            @if (settings.registrationMode !== 'open') {
              <pn-list
                [header]="t('admin.registration.household.title')"
                [footer]="t('admin.registration.household.footer')"
              >
                <pn-list-row>
                  <span pnTitle class="ft-row-title-wrap">{{
                    t('admin.registration.household.allow')
                  }}</span>
                  <pn-switch
                    pnTrailing
                    [label]="t('admin.registration.household.allow')"
                    [checked]="settings.householdInviteSignup"
                    [disabled]="busy() || !online()"
                    (checkedChange)="save({ householdInviteSignup: $event })"
                  />
                </pn-list-row>
              </pn-list>
            }
            <ft-create-invitation-sheet [(open)]="creating" (changed)="read.load()" />
            <ft-open-invitation-sheet
              [invitation]="selected()"
              [(open)]="selectedOpen"
              (withdrawn)="readAgain()"
            />
          }
        </ft-admin-state>
      </div>
    </ng-container>
  `,
})
export class RegistrationPage {
  private readonly admin = inject(AdminService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
  private readonly focus = inject(PageFocus);
  private readonly focusAgain = errorFocus();
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;

  protected readonly read = new AdminRead<SignUp>(async () => {
    const [settings, invitations] = await Promise.all([
      this.admin.registration(),
      this.admin.invitations(),
    ]);
    return { settings, invitations };
  });
  protected readonly invitations = computed(() => this.read.data()?.invitations ?? []);
  /** B35. Opens by itself for somebody who comes from B20, as soon as the page stands there. */
  protected readonly creating = signal(false);
  /** The invitation B36 shows. */
  protected readonly selected = signal<AdminInvitation | null>(null);
  protected readonly selectedOpen = signal(false);
  /** The change that is being saved. */
  private readonly saving = signal<AdminRegistrationUpdateRequest | null>(null);
  protected readonly busy = computed(() => this.saving() !== null);
  /** With the change that is being saved. */
  protected readonly shown = computed(() => {
    const settings = this.read.data()?.settings;
    return settings && { ...settings, ...this.saving() };
  });
  private readonly failure = signal<{
    change: AdminRegistrationUpdateRequest;
    message: Message;
  } | null>(null);
  /** What could not be saved, until it is as it was wanted, however that came about. */
  protected readonly problem = computed(() => {
    const failed = this.failure();
    return failed && !this.isSaved(failed.change) ? failed : null;
  });

  protected readonly modes = computed(() => {
    this.language.lang();
    const t = (key: string, params = {}) =>
      this.transloco.translate<string>(`admin.registration.${key}`, params);
    const household = this.shown()?.householdInviteSignup;
    return MODES.map((mode) => {
      const text = t(`text.${mode === 'closed' && household ? 'closedHousehold' : mode}`);
      return { value: mode, label: t('choice', { mode: t(`mode.${mode}`), text }) };
    });
  });

  constructor() {
    const info = this.router.currentNavigation()?.extras.info as
      { createInvitation?: boolean } | undefined;
    if (!info?.createInvitation) return;
    const arrival = effect(() => {
      const settings = this.read.data()?.settings;
      if (!settings) return;
      arrival.destroy();
      if (settings.registrationMode !== 'closed') untracked(() => this.creating.set(true));
    });
  }

  protected chooseMode(value: string | undefined): void {
    const registrationMode = MODES.find((mode) => mode === value);
    if (registrationMode) void this.save({ registrationMode });
  }

  protected readonly retry = (): void => {
    const failed = this.problem();
    if (failed) void this.save(failed.change);
  };

  protected show(invitation: AdminInvitation): void {
    this.selected.set(invitation);
    this.selectedOpen.set(true);
  }

  /** After B36, whose row is gone then. */
  protected async readAgain(): Promise<void> {
    await this.read.load();
    this.focus.keep();
  }

  protected toAdmin(): void {
    void this.router.navigateByUrl('/admin');
  }

  protected async save(change: AdminRegistrationUpdateRequest): Promise<void> {
    if (this.busy() || !this.online() || !this.read.allowed()) return;
    const pressed = this.document.activeElement;
    this.saving.set(change);
    this.failure.set(null);
    try {
      await this.settle(change);
    } finally {
      this.saving.set(null);
      // Back to what was pressed, which could not keep the focus; if it is gone, to the title.
      if (pressed instanceof HTMLElement && pressed.isConnected) this.focusAgain(pressed);
      this.focus.keep();
    }
  }

  private async settle(change: AdminRegistrationUpdateRequest): Promise<void> {
    let error: ApiError | null = null;
    try {
      const settings = await this.admin.updateRegistration(change);
      this.read.update((data) => ({ ...data, settings }));
    } catch (thrown) {
      error = toApiError(thrown);
    }
    // Somebody else is here now, or nobody.
    if (error instanceof SessionOverError || !this.read.allowed()) return;
    if (error?.code === null) await this.read.load();
    if (error === null || (error.code === null && this.isSaved(change))) {
      void this.session.refreshConfig();
      this.toast.show(this.transloco.translate('admin.registration.saved'), { tone: 'success' });
      return;
    }
    const message = hasErrorCode(error, ErrorCode.UNAUTHENTICATED)
      ? { key: 'admin.user.signedInAgain', params: {} }
      : errorMessage(error);
    this.failure.set({ change, message });
    if (this.destroyRef.destroyed) {
      this.toast.show(this.transloco.translate(message.key, message.params), { tone: 'danger' });
    }
  }

  private isSaved(change: AdminRegistrationUpdateRequest): boolean {
    const settings = this.read.data()?.settings;
    const keys = Object.keys(change) as (keyof AdminRegistration)[];
    return settings !== undefined && keys.every((key) => settings[key] === change[key]);
  }
}
