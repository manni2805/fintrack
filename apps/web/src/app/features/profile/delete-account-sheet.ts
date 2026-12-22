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
import { ErrorCode, type MfaProofRequest } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { PnI18n } from '@manni2805/pane/core';
import { PN_SHEET_DATA, PnSheetRef } from '@manni2805/pane/sheet';
import { ApiError, hasErrorCode } from '../../core/api/api-error';
import { MfaService } from '../../core/auth/mfa.service';
import { SessionService } from '../../core/auth/session.service';
import { AdminLink } from '../admin/admin-link';
import { MfaProofStep } from '../mfa/proof-step';
import { AccountDeletion } from './account-deletion';
import { AdministratorNotice } from './administrator-notice';

export interface DeleteAccountData {
  /** Whether a second factor is on, as far as S15 knows. */
  needsCode: boolean;
}

/**
 * B26 · Delete user account, a sheet opened with `PnSheet.open()`: what goes and what stays, then the
 * current password and, with a second factor, a code (`MfaProofStep`). The focus does not jump to
 * the password, because the consequences come first.
 *
 * Opening it reads two things again, and works without their answers: whether a code is needed (if
 * the app does not know, the API asks for it without counting an attempt), and the households whose
 * only member the user is, to name them. Password and code are gone with the sheet, which also
 * closes when the session ends (E5).
 *
 * The administrator reads instead that the role has to go to somebody else first, and nothing is
 * asked. The API refuses it in any case (`409`), also if the app did not know of the role yet.
 */
@Component({
  selector: 'ft-delete-account-sheet',
  imports: [AdministratorNotice, MfaProofStep, PnButton, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      @if (isAdministrator()) {
        <ft-administrator-notice (administration)="openAdministration()" />
      } @else {
        <ft-mfa-proof-step
          #proof
          destructive
          [focusFirst]="false"
          [askCode]="needsCode()"
          [text]="t('profile.deletion.intro')"
          [submitLabel]="t('profile.deletion.title')"
          [prove]="remove"
        >
          <ul ftProofDetails class="ft-consequences t-body">
            <li>{{ t('profile.deletion.private') }}</li>
            <li>{{ t('profile.deletion.manager') }}</li>
            <li>{{ t('profile.deletion.records') }}</li>
            <li>{{ t('profile.deletion.rates') }}</li>
            <li>
              {{ t('profile.deletion.last') }}
              @if (households().length > 0) {
                {{ t('profile.deletion.lastNames', { names: quotedNames(t) }) }}
              }
            </li>
          </ul>
          <p ftProofDetails class="t-body">
            {{ t(needsCode() ? 'profile.deletion.proofWithCode' : 'profile.deletion.proof') }}
          </p>
          <button
            ftProofAction
            pnButton
            type="button"
            variant="plain"
            size="lg"
            block
            [disabled]="proof.busy()"
            (click)="sheet.close()"
          >
            {{ t('profile.deletion.keep') }}
          </button>
        </ft-mfa-proof-step>
      }
    </ng-container>
  `,
})
export class DeleteAccountSheet {
  private readonly deletion = inject(AccountDeletion);
  private readonly mfa = inject(MfaService);
  private readonly i18n = inject(PnI18n);
  private readonly session = inject(SessionService);
  private readonly adminLink = inject(AdminLink);
  protected readonly sheet = inject(PnSheetRef);

  protected readonly needsCode = signal((inject(PN_SHEET_DATA) as DeleteAccountData).needsCode);
  protected readonly households = signal<string[]>([]);
  /** The API said so: the role came since the app has read the user. */
  private readonly refused = signal(false);
  protected readonly isAdministrator = computed(
    () => this.refused() || this.session.user()?.isInstanceAdmin === true,
  );

  constructor() {
    const subscription = this.session.ended.subscribe(() => this.sheet.close());
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
    effect(() => {
      if (!this.isAdministrator()) untracked(() => this.read());
    });
  }

  private read(): void {
    this.mfa.status().then(
      ({ enabled }) => this.needsCode.set(enabled),
      () => undefined,
    );
    this.deletion.householdsWithoutOthers().then(
      (names) => this.households.set(names),
      () => undefined,
    );
  }

  protected openAdministration(): void {
    this.sheet.close();
    void this.adminLink.open();
  }

  /** A name can read like a sentence, so each one is in the quotation marks of the language. */
  protected quotedNames(t: (key: string, params: { name: string }) => string): string {
    const names = this.households().map((name) => t('profile.deletion.quotedName', { name }));
    return new Intl.ListFormat(this.i18n.locale(), { type: 'conjunction' }).format(names);
  }

  protected readonly remove = async (proof: MfaProofRequest): Promise<void> => {
    const { currentPassword } = proof;
    try {
      await this.deletion.delete(this.needsCode() ? proof : { currentPassword });
    } catch (error) {
      if (hasErrorCode(error, ErrorCode.LAST_INSTANCE_ADMIN)) {
        this.refused.set(true);
        return;
      }
      // The factor was set up in another tab since the state was read.
      if (error instanceof ApiError && error.fieldErrors['code']) this.needsCode.set(true);
      throw error;
    }
  };
}
