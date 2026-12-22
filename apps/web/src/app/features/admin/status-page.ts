import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import type { AdminStatus } from '@fintrack/shared';
import { ErrorCode } from '@fintrack/shared/error-code';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { PnToast, type PnToastTone } from '@manni2805/pane/toast';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { AdminService } from '../../core/admin/admin.service';
import {
  type ApiError,
  SessionOverError,
  hasErrorCode,
  toApiError,
} from '../../core/api/api-error';
import { errorMessage } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { FormatService } from '../../core/format/format.service';
import { Connectivity } from '../../core/network/connectivity';
import { NotificationBell } from '../notifications/notification-bell';
import { AdminRead } from './admin-read';
import { AdminState } from './admin-state';
import { CodeText } from './code-text';

interface StatusRow {
  /** Below `admin.status`. */
  title: string;
  /** The environment variable that sets it. */
  variable?: string;
  /** Below `admin.status`, for a value in words. */
  text?: string;
  value?: string;
  /** An address: it may be long, and nobody translates it. */
  address?: boolean;
}

/**
 * S34 · Status (`/admin/status`): whether FinTrack is set up correctly. Only to look at; what comes
 * from the environment names its variable (ADR 0018). The API never says anything about a secret.
 *
 * With mail the administrator can send a test mail to the own address. It is never sent twice by
 * itself: after a lost answer or D02 the page says what is known, and the administrator decides.
 */
@Component({
  selector: 'ft-status-page',
  imports: [
    AdminState,
    CodeText,
    NgTemplateOutlet,
    NotificationBell,
    PageHeader,
    PnBanner,
    PnButton,
    PnIconGroup,
    PnList,
    PnListRow,
    PnSectionHeader,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header [title]="t('admin.status.title')" (navigate)="toAdmin()">
        <pn-icon-group pnTrailing [label]="t('admin.status.title')">
          <ft-notification-bell />
        </pn-icon-group>
      </ft-page-header>
      <ng-template #rows let-list>
        @for (row of list; track row.title) {
          <pn-list-row [class.ft-address-row]="row.address">
            <span pnTitle class="ft-row-title-wrap">{{ t('admin.status.' + row.title) }}</span>
            @if (row.variable) {
              <code pnSubtitle class="ft-code t-footnote" translate="no">{{ row.variable }}</code>
            }
            <span pnValue [attr.translate]="row.address ? 'no' : null">{{
              row.text ? t('admin.status.' + row.text) : row.value
            }}</span>
          </pn-list-row>
        }
      </ng-template>
      <div class="ft-page">
        <ft-admin-state height="320" hintId="ft-status-offline" [read]="read" (back)="toAdmin()">
          @if (groups(); as group) {
            <p class="ft-status-intro t-body"><ft-code-text [text]="t('admin.status.intro')" /></p>
            <pn-list [header]="t('admin.status.signIn')">
              <ng-container *ngTemplateOutlet="rows; context: { $implicit: group.signIn }" />
            </pn-list>
            <section>
              <pn-section-header [title]="t('admin.status.mail.title')" />
              @if (group.mail; as mail) {
                <pn-list>
                  <ng-container *ngTemplateOutlet="rows; context: { $implicit: mail }" />
                </pn-list>
                <button
                  pnButton
                  class="ft-test-mail"
                  variant="tinted"
                  size="lg"
                  block
                  type="button"
                  icon="send"
                  [loading]="showSending()"
                  [disabled]="!online()"
                  [attr.aria-describedby]="online() ? 'ft-test-mail-to' : 'ft-status-offline'"
                  (click)="sendTestMail()"
                >
                  {{ t('admin.status.testMail.send') }}
                </button>
                <p class="ft-section-hint ft-long-name t-footnote" id="ft-test-mail-to">
                  {{ t('admin.status.testMail.to', { address: address() }) }}
                </p>
              } @else {
                <pn-banner tone="info" [title]="t('admin.status.mail.off.title')">
                  {{ t('admin.status.mail.off.body') }}
                </pn-banner>
              }
            </section>
            <section>
              <pn-section-header [title]="t('admin.status.network.title')" />
              <div class="ft-stack">
                @if (read.data()?.clientAddressIsGateway) {
                  <pn-banner tone="warning" [title]="t('admin.status.network.gateway.title')">
                    {{ t('admin.status.network.gateway.body') }}
                  </pn-banner>
                }
                <pn-list>
                  <ng-container *ngTemplateOutlet="rows; context: { $implicit: group.network }" />
                  <ft-code-text pnFooter [text]="t('admin.status.network.footer')" />
                </pn-list>
              </div>
            </section>
            <pn-list
              [header]="t('admin.status.database.title')"
              [footer]="t('admin.status.database.footer')"
            >
              <ng-container *ngTemplateOutlet="rows; context: { $implicit: group.database }" />
            </pn-list>
          }
        </ft-admin-state>
      </div>
    </ng-container>
  `,
})
export class StatusPage {
  private readonly admin = inject(AdminService);
  private readonly router = inject(Router);
  private readonly format = inject(FormatService);
  private readonly session = inject(SessionService);
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);
  private readonly focus = inject(PageFocus);
  private readonly focusAgain = errorFocus();
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  protected readonly online = inject(Connectivity).online;

  protected readonly read = new AdminRead<AdminStatus>(() => this.admin.status());

  protected readonly groups = computed(() => {
    const status = this.read.data();
    return status && this.rowsOf(status);
  });

  protected readonly address = computed(() => this.session.user()?.email);
  private readonly sending = signal(false);
  protected readonly showSending = delayedLoading(this.sending, LOADING_DELAY.button);

  protected toAdmin(): void {
    void this.router.navigateByUrl('/admin');
  }

  protected async sendTestMail(): Promise<void> {
    if (this.sending() || !this.online() || !this.read.allowed()) return;
    const pressed = this.document.activeElement;
    this.sending.set(true);
    try {
      await this.settle();
    } finally {
      this.sending.set(false);
      // Back to the button, which could not keep the focus; if it is gone, to the title.
      if (pressed instanceof HTMLElement && pressed.isConnected) this.focusAgain(pressed);
      this.focus.keep();
    }
  }

  private async settle(): Promise<void> {
    let error: ApiError | null = null;
    try {
      await this.admin.sendTestMail();
    } catch (thrown) {
      error = toApiError(thrown);
    }
    // Somebody else is here now, or nobody.
    if (error instanceof SessionOverError || !this.read.allowed()) return;
    if (error === null) return this.say('admin.status.testMail.sent', 'success');
    if (hasErrorCode(error, ErrorCode.MAIL_DISABLED)) {
      // The page then says so itself.
      if (!this.destroyRef.destroyed) await this.read.load();
    } else if (hasErrorCode(error, ErrorCode.MAIL_DELIVERY_FAILED)) {
      this.say('admin.status.testMail.failed', 'warning');
    } else if (hasErrorCode(error, ErrorCode.UNAUTHENTICATED)) {
      this.say('admin.status.testMail.signedInAgain', 'warning');
    } else if (error.code === null) {
      this.say('admin.status.testMail.unanswered', 'warning');
    } else {
      const { key, params } = errorMessage(error);
      this.say(key, 'danger', params);
    }
  }

  private say(key: string, tone: PnToastTone, params: Record<string, unknown> = {}): void {
    this.toast.show(this.transloco.translate(key, params), { tone });
  }

  private rowsOf(status: AdminStatus): Record<'signIn' | 'network' | 'database', StatusRow[]> & {
    mail: StatusRow[] | null;
  } {
    const { mail, lastRatesRunAt: run } = status;
    return {
      signIn: [
        { title: 'localSignIn', text: 'on' },
        { title: 'mfa', variable: 'AUTH_LOCAL_MFA', text: status.localMfa },
      ],
      mail: mail && [
        { title: 'mail.server', variable: 'SMTP_HOST', value: mail.server, address: true },
        { title: 'mail.sender', variable: 'SMTP_FROM', value: mail.sender, address: true },
      ],
      network: [
        {
          title: 'network.instance',
          variable: 'APP_URL',
          value: new URL(status.appUrl).host,
          address: true,
        },
        { title: 'network.client', value: status.clientAddress, address: true },
      ],
      database: [
        { title: 'database.postgres', text: 'database.connected' },
        { title: 'database.size', value: this.format.megabytes(status.databaseSizeBytes) },
        run
          ? {
              title: 'database.rates',
              value: `${this.format.relativeDay(run)}, ${this.format.time(run)}`,
            }
          : { title: 'database.rates', text: 'database.never' },
      ],
    };
  }
}
