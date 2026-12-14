import {
  ChangeDetectionStrategy,
  Component,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { MfaStatusResponse } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner, PnList, PnListRow, PnSheet } from '@manni2805/pane';
import { type Message, errorMessage } from '../../core/api/error-message';
import { MfaService } from '../../core/auth/mfa.service';
import { MfaManageSheet } from '../mfa/manage-sheet';
import { fewRecoveryCodes } from '../mfa/recovery-codes-left';
import { MfaSetUpSheet } from '../mfa/set-up-sheet';
import { ChangePasswordSheet } from './change-password-sheet';

/**
 * "Security" of S15: "Change password" (B25) and "Two-factor sign-in" with "On" or "Off", which
 * opens B29 or B30 (ADR 0024). Two or fewer recovery codes left: a warning below. Offline both
 * sheets open and disable their changes there (ADR 0014).
 */
@Component({
  selector: 'ft-security-section',
  imports: [MfaManageSheet, MfaSetUpSheet, PnBanner, PnList, PnListRow, TranslocoDirective],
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
          <pn-list-row
            class="ft-mfa-row"
            icon="check-circle"
            [title]="t('profile.mfa')"
            chevron
            (click)="openMfa()"
          >
            @if (mfa(); as status) {
              <span pnValue>{{ t(status.enabled ? 'profile.mfaOn' : 'profile.mfaOff') }}</span>
            }
          </pn-list-row>
        }
      </pn-list>
      @if (mfa(); as status) {
        @if (fewCodes(status)) {
          <pn-banner tone="warning">
            {{ t('mfa.manage.fewCodes', { n: status.recoveryCodesLeft }) }}
          </pn-banner>
        }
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
  private readonly transloco = inject(TranslocoService);
  private readonly setUp = viewChild(MfaSetUpSheet);
  private readonly manage = viewChild(MfaManageSheet);

  protected readonly mfa = signal<MfaStatusResponse | null>(null);
  protected readonly mfaError = signal<Message | null>(null);
  protected readonly fewCodes = fewRecoveryCodes;
  protected readonly setUpOpen = signal(false);
  protected readonly manageOpen = signal(false);

  constructor() {
    void this.loadMfa();
  }

  /** For the page: recovery codes that are not saved yet ask before they are lost. */
  async mayLeave(): Promise<boolean> {
    return (
      ((await this.setUp()?.mayLeave()) ?? true) && ((await this.manage()?.mayLeave()) ?? true)
    );
  }

  /** Reads the state; the old one stays until the answer is here, because an open sheet needs it. */
  protected readonly loadMfa = async (): Promise<void> => {
    this.mfaError.set(null);
    try {
      this.mfa.set(await this.service.status());
    } catch (error) {
      this.mfaError.set(errorMessage(error));
    }
  };

  protected changedMfa(): void {
    void this.loadMfa();
    this.changed.emit();
  }

  /** Nothing to open while the first answer is on its way. */
  protected openMfa(): void {
    const status = this.mfa();
    if (status) (status.enabled ? this.manageOpen : this.setUpOpen).set(true);
  }

  protected changePassword(): void {
    this.sheet.open(ChangePasswordSheet, undefined, {
      title: this.transloco.translate('profile.changePassword'),
    });
  }
}
