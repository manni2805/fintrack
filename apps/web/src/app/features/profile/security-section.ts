import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { ErrorCode, type MfaStatusResponse } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBadge } from '@manni2805/pane/badge';
import { PnBanner } from '@manni2805/pane/banner';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSheet } from '@manni2805/pane/sheet';
import { PnToast } from '@manni2805/pane/toast';
import { readAgain } from '../../core/network/read-again';
import { type Message, errorMessage } from '../../core/api/error-message';
import { MfaService } from '../../core/auth/mfa.service';
import { MfaManageSheet } from '../mfa/manage-sheet';
import { fewRecoveryCodes } from '../mfa/recovery-codes-left';
import { MfaSetUpSheet } from '../mfa/set-up-sheet';
import { ChangePasswordSheet } from './change-password-sheet';

/**
 * "Security" of S15: "Change password" (B25) and "Two-factor sign-in" with "On" or "Off", which
 * opens B29 or B30 (ADR 0024). Two or fewer recovery codes left: a warning badge in the row. Offline
 * both sheets open and disable their changes there (ADR 0014).
 */
@Component({
  selector: 'ft-security-section',
  imports: [
    MfaManageSheet,
    MfaSetUpSheet,
    PnBadge,
    PnBanner,
    PnList,
    PnListRow,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <pn-list [header]="t('profile.security')">
        <pn-list-row
          icon="lock"
          [title]="t('profile.changePassword')"
          chevron
          (click)="changePassword()"
        />
        @if (mfaError(); as error) {
          <pn-banner tone="danger" [action]="{ label: t('common.retry'), onClick: loadMfa }">
            {{ t(error.key, error.params) }}
          </pn-banner>
        } @else {
          <pn-list-row class="ft-mfa-row" icon="shield" chevron (click)="openMfa()">
            <span pnTitle class="ft-row-title-wrap">{{ t('profile.mfa') }}</span>
            @if (fewCodes(); as status) {
              <span pnSubtitle>
                <pn-badge tone="warning">{{
                  t('profile.mfaFewCodes', { n: status.recoveryCodesLeft })
                }}</pn-badge>
              </span>
            }
            @if (mfa(); as status) {
              <span pnValue>{{ t(status.enabled ? 'profile.mfaOn' : 'profile.mfaOff') }}</span>
            }
          </pn-list-row>
        }
      </pn-list>
      @if (mfa(); as status) {
        <ft-mfa-set-up-sheet [(open)]="setUpOpen" (changed)="changedMfa()" />
        <ft-mfa-manage-sheet [(open)]="manageOpen" [status]="status" (changed)="changedMfa()" />
      }
    </ng-container>
  `,
})
export class SecuritySection {
  /** The second factor changed, which can sign out the other devices. */
  readonly changed = output();

  private readonly service = inject(MfaService);
  private readonly sheet = inject(PnSheet);
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);
  private readonly setUp = viewChild(MfaSetUpSheet);
  private readonly manage = viewChild(MfaManageSheet);

  protected readonly mfa = signal<MfaStatusResponse | null>(null);
  /** For the page: whether the second factor is on, as far as it is known (B26). */
  readonly mfaEnabled = computed(() => this.mfa()?.enabled ?? false);
  /** Requests for the state so far, and the newest of them that was answered. */
  private reads = 0;
  private newestRead = 0;
  protected readonly mfaError = signal<Message | null>(null);
  /** The state while its recovery codes are running out. */
  protected readonly fewCodes = computed(() => {
    const status = this.mfa();
    return status && fewRecoveryCodes(status) ? status : null;
  });
  protected readonly setUpOpen = signal(false);
  protected readonly manageOpen = signal(false);

  constructor() {
    readAgain(() => void this.loadMfa());
    void this.loadMfa();
  }

  /** For the page: recovery codes that are not saved yet ask before they are lost. */
  async mayLeave(): Promise<boolean> {
    return (
      ((await this.setUp()?.mayLeave()) ?? true) && ((await this.manage()?.mayLeave()) ?? true)
    );
  }

  /** For the page: whether `mayLeave()` has to ask. */
  async holdsCodes(): Promise<boolean> {
    return (
      ((await this.setUp()?.holdsCodes()) ?? false) ||
      ((await this.manage()?.holdsCodes()) ?? false)
    );
  }

  /** Reads the state; the old one stays until the answer is here, because an open sheet needs it. */
  protected readonly loadMfa = async (): Promise<void> => {
    this.mfaError.set(null);
    const known = this.newestRead;
    try {
      await this.readMfa();
    } catch (error) {
      // Not if another request was answered meanwhile.
      if (known === this.newestRead) this.mfaError.set(errorMessage(error));
    }
  };

  /**
   * An answer that a newer one has overtaken does not count. `true`: nothing has asked again since,
   * so no change made here was answered meanwhile.
   */
  private async readMfa(): Promise<boolean> {
    const read = ++this.reads;
    const status = await this.service.status();
    if (read < this.newestRead) return false;
    this.newestRead = read;
    this.mfa.set(status);
    this.mfaError.set(null);
    return read === this.reads;
  }

  protected changedMfa(): void {
    // What was asked before the change does not count any more, even if reading it again fails.
    this.newestRead = ++this.reads;
    void this.loadMfa();
    this.changed.emit();
  }

  /**
   * Opens the sheet with the state that is known and reads it again: signing in with a recovery code
   * (D02) uses one up. If that fails, e.g. offline, the known state stays. If it was turned on or off
   * in another tab, the sheet does not fit any more and closes with the reason. Nothing to open while
   * the first answer is on its way.
   */
  protected async openMfa(): Promise<void> {
    const known = this.mfa();
    if (!known) return;
    const open = known.enabled ? this.manageOpen : this.setUpOpen;
    open.set(true);
    const newest = await this.readMfa().catch(() => false);
    if (!newest || !open() || this.mfa()?.enabled === known.enabled) return;
    open.set(false);
    const reason = known.enabled ? ErrorCode.MFA_NOT_ENABLED : ErrorCode.MFA_ALREADY_ENABLED;
    this.toast.show(this.transloco.translate(`errors.code.${reason}`), { tone: 'danger' });
  }

  protected changePassword(): void {
    this.sheet.open(ChangePasswordSheet, undefined, {
      title: this.transloco.translate('profile.changePassword'),
    });
  }
}
