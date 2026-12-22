import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { type AdminUserSummary, ErrorCode, type MfaProofRequest } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnAvatar } from '@manni2805/pane/avatar';
import { PnButton } from '@manni2805/pane/button';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSheetComponent } from '@manni2805/pane/sheet';
import { PnToast } from '@manni2805/pane/toast';
import { bankInitials } from '../../building-blocks/bank-logo/bank-logo';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import { ApiError, SessionOverError, hasErrorCode } from '../../core/api/api-error';
import { type Message, errorMessage, fieldMessages } from '../../core/api/error-message';
import { HOME_URL, SessionService } from '../../core/auth/session.service';
import { Connectivity } from '../../core/network/connectivity';
import { MfaProofStep } from '../mfa/proof-step';
import { StepFailure } from '../mfa/step-errors';
import { StepSheet } from '../mfa/step-sheet';
import { AdminTransfer } from './admin-transfer';
import { TransferPeopleStep } from './transfer-people-step';
import { TransferSetUpStep } from './transfer-set-up-step';

type State = { kind: 'choice'; reason?: Message } | { kind: 'proof'; user: AdminUserSummary };

const TARGET_INVALID: Message = { key: 'errors.code.TRANSFER_TARGET_INVALID', params: {} };

/** The person cannot get the role (any more), or the API does not even take the id. */
const isTargetInvalid = (error: unknown): boolean =>
  hasErrorCode(error, ErrorCode.TRANSFER_TARGET_INVALID) ||
  (error instanceof ApiError && error.fieldErrors['userId'] !== undefined);

/**
 * B38 · Transfer administrator role, opened from S30: choose the person, then prove who sits here with
 * password and code. An administrator without a second factor is sent to B29 first.
 *
 * The one request goes out after the confirmation, so “Cancel” uses up no code and keeps what was
 * typed. Password and code live in their step: they are gone on the way back to the people and with
 * the sheet. It closes when the role is gone, whoever moved it, and with the session (E5).
 */
@Component({
  selector: 'ft-transfer-sheet',
  imports: [
    MfaProofStep,
    PnAvatar,
    PnButton,
    PnList,
    PnListRow,
    PnSheetComponent,
    TransferPeopleStep,
    TransferSetUpStep,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <pn-sheet [title]="t('admin.transfer.title')" [open]="open()" (closed)="steps.leave()">
        @if (steps.rendered()) {
          @let state = steps.state();
          @if (state.kind === 'proof') {
            <ft-mfa-proof-step
              #proof
              askCode
              destructive
              [text]="t('admin.transfer.text', { name: state.user.name })"
              [submitLabel]="t('admin.transfer.submit')"
              [ask]="ask"
              [prove]="prove"
            >
              <pn-list ftProofSubject>
                <pn-list-row class="ft-user-row">
                  <pn-avatar pnIcon size="sm" [initials]="initials(state.user.name)" />
                  <span pnTitle class="ft-row-title-wrap ft-long-name">{{
                    state.user.name
                  }}</span>&ngsp;
                  <span pnSubtitle class="ft-user-lines">
                    <span class="ft-user-line ft-user-address">{{ state.user.email }}</span>
                  </span>
                </pn-list-row>
              </pn-list>
              <button
                ftProofAction
                pnButton
                variant="plain"
                size="lg"
                block
                type="button"
                [disabled]="proof.busy()"
                (click)="steps.show({ kind: 'choice' })"
              >
                {{ t('admin.transfer.another') }}
              </button>
            </ft-mfa-proof-step>
          } @else if (needsSetUp()) {
            <ft-transfer-set-up-step (setUp)="setUp.emit()" />
          } @else if (state.kind === 'choice') {
            <ft-transfer-people-step
              [reason]="state.reason"
              (chosen)="steps.show({ kind: 'proof', user: $event })"
              (back)="open.set(false)"
            />
          }
        }
      </pn-sheet>
    </ng-container>
  `,
})
export class TransferSheet {
  readonly open = model(false);
  /** Whether the administrator has a second factor, as far as the page knows. */
  readonly mfaEnabled = input.required<boolean>();
  /** The second factor is to be set up instead (B29). */
  readonly setUp = output();
  /** The second factor is off, other than the page knows. */
  readonly mfaMissing = output();

  private readonly transfer = inject(AdminTransfer);
  private readonly session = inject(SessionService);
  private readonly online = inject(Connectivity).online;
  private readonly dialog = inject(PnDialog);
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly focus = inject(PageFocus);
  private readonly destroyRef = inject(DestroyRef);
  private readonly proof = viewChild(MfaProofStep);

  protected readonly initials = bankInitials;
  protected readonly steps = new StepSheet<State>(this.open, { kind: 'choice' });
  /** The API said so after the page had read it; until the next opening. */
  private readonly turnedOff = signal(false);
  protected readonly needsSetUp = computed(() => !this.mfaEnabled() || this.turnedOff());

  constructor() {
    effect(() => {
      if (this.open()) untracked(() => this.turnedOff.set(false));
    });
    effect(() => {
      if (!this.open() || this.session.user()?.isInstanceAdmin) return;
      untracked(() => {
        this.open.set(false);
        this.focus.keep();
      });
    });
  }

  /** Asked before anything is sent; the connection, the role or the session may go meanwhile. */
  protected readonly ask = async (): Promise<boolean> => {
    const state = this.steps.state();
    if (state.kind !== 'proof') return false;
    const t = (key: string, params = {}) => this.transloco.translate<string>(key, params);
    const confirmed = await this.dialog.confirm({
      title: t('admin.transfer.ask.title'),
      text: t('admin.transfer.ask.text', { name: state.user.name }),
      confirmLabel: t('admin.transfer.submit'),
      cancelLabel: t('common.cancel'),
      kind: 'destructive',
    });
    if (!confirmed) this.proof()?.focusPassword();
    return confirmed && this.open() && this.online();
  };

  protected readonly prove = async (proof: MfaProofRequest): Promise<void> => {
    const state = this.steps.state();
    if (state.kind !== 'proof') return;
    try {
      if (await this.transfer.transfer({ ...proof, userId: state.user.id })) await this.finish();
    } catch (error) {
      // Nobody is here any more who has asked for it.
      if (error instanceof SessionOverError) throw error;
      const mfaMissing = hasErrorCode(error, ErrorCode.MFA_NOT_ENABLED);
      if (mfaMissing && !this.destroyRef.destroyed) this.mfaMissing.emit();
      // Closed meanwhile, and perhaps opened again for somebody else, whose step stays as it is.
      if (this.destroyRef.destroyed || !this.open() || this.steps.state() !== state) {
        this.sayFailed(error, state.user);
      } else if (isTargetInvalid(error)) {
        this.steps.show({ kind: 'choice', reason: TARGET_INVALID });
      } else if (mfaMissing) {
        this.turnedOff.set(true);
        this.steps.show({ kind: 'choice' });
      } else {
        throw error;
      }
    }
  };

  /** What the step would have shown. */
  private sayFailed(error: unknown, { name }: AdminUserSummary): void {
    const t = ({ key, params }: Message) => this.transloco.translate<string>(key, params);
    let text: string;
    if (isTargetInvalid(error)) text = `${name}: ${t(TARGET_INVALID)}`;
    else if (error instanceof StepFailure) text = t(error.text);
    else {
      const [message = errorMessage(error)] = Object.values(fieldMessages(error));
      text = `${t({ key: 'error.notSaved.title', params: {} })}: ${t(message)}`;
    }
    this.toast.show(text, { tone: 'danger' });
  }

  /** The administration is closed to this user now; whoever has left it meanwhile stays there. */
  private async finish(): Promise<void> {
    if (!this.destroyRef.destroyed) {
      this.open.set(false);
      // Back must not lead to “No access”.
      await this.router.navigateByUrl(HOME_URL, { replaceUrl: true });
    }
    this.toast.show(this.transloco.translate('admin.transfer.done'), { tone: 'success' });
    this.focus.keep();
  }
}
