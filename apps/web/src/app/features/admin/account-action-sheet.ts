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
} from '@angular/core';
import {
  type AdminUserInfo,
  ErrorCode,
  type IdentityProofRequest,
  type MfaProofRequest,
} from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnSheetComponent } from '@manni2805/pane/sheet';
import { PnToast } from '@manni2805/pane/toast';
import { AdminService } from '../../core/admin/admin.service';
import { ApiError, SessionOverError } from '../../core/api/api-error';
import { errorMessage } from '../../core/api/error-message';
import { MfaService } from '../../core/auth/mfa.service';
import { SessionService } from '../../core/auth/session.service';
import { MfaProofStep } from '../mfa/proof-step';
import { StepFailure } from '../mfa/step-errors';
import { StepSheet } from '../mfa/step-sheet';
import { LinkStep } from './link-step';

/** An action on somebody else's account that needs the proof that the administrator sits here. */
export type AccountAction = 'link' | 'reset' | 'delete';

type State = { kind: 'proof' } | { kind: 'link'; link: string };

/** The account has changed since the page read it, so the action makes no sense any more. */
const OUTDATED = new Set<ErrorCode | null>([
  ErrorCode.USER_DEACTIVATED,
  ErrorCode.USER_HAS_NO_PASSWORD,
  ErrorCode.MFA_NOT_ENABLED,
  ErrorCode.FORBIDDEN,
]);

const failure = (key: string): StepFailure =>
  // The code of the administrator may be used up, whatever became of the action.
  new StepFailure({ key, params: {} }, true);

/**
 * B34 · Account action, opened from S32: create a password link, reset the second factor or delete the
 * account, after the current password of the administrator and, with a second factor, a code.
 *
 * The link is only in the answer and only in this sheet: it is forgotten when the sheet closes, also
 * because the session has ended. No action is sent again by itself. After a lost answer the user is
 * read again and the sheet says what is true; a link that got lost cannot be read, a new one replaces it.
 */
@Component({
  selector: 'ft-account-action-sheet',
  imports: [MfaProofStep, LinkStep, PnSheetComponent, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      @let state = steps.state();
      @let texts = 'admin.action.' + action();
      <pn-sheet
        [title]="t(texts + (state.kind === 'link' ? '.readyTitle' : '.title'))"
        [open]="open()"
        (closed)="steps.leave()"
      >
        @if (steps.rendered()) {
          @if (state.kind === 'link') {
            <ft-link-step
              [text]="t('admin.action.link.give', { name: user().name })"
              [link]="state.link"
              [validity]="t('admin.action.link.once')"
              (done)="open.set(false)"
            />
          } @else {
            <!-- Each opening starts with empty fields. -->
            @for (opening of [openings()]; track opening) {
              <ft-mfa-proof-step
                [askCode]="needsCode()"
                [destructive]="action() !== 'link'"
                [text]="
                  t(texts + (setUpAgain() ? '.textRequired' : '.text'), { name: user().name })
                "
                [submitLabel]="t(texts + '.submit')"
                [prove]="prove"
              />
            }
          }
        }
      </pn-sheet>
    </ng-container>
  `,
})
export class AccountActionSheet {
  readonly open = model(false);
  readonly user = input.required<AdminUserInfo>();
  readonly action = input.required<AccountAction>();
  /** The account may not be what `user` says any more. */
  readonly changed = output();
  /** The account does not exist any more. */
  readonly gone = output<ApiError>();
  /** This sheet has deleted the account. */
  readonly deleted = output();

  private readonly admin = inject(AdminService);
  private readonly mfa = inject(MfaService);
  private readonly session = inject(SessionService);
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly steps = new StepSheet<State>(this.open, { kind: 'proof' });
  protected readonly openings = signal(0);
  /** Whether the administrator has a second factor, as far as the app knows. */
  protected readonly needsCode = signal(false);
  protected readonly setUpAgain = computed(
    () => this.action() === 'reset' && this.session.config()?.localMfa === 'required',
  );

  constructor() {
    effect(() => {
      if (this.open()) untracked(() => this.opened());
    });
  }

  private opened(): void {
    this.openings.update((n) => n + 1);
    // Works without an answer: the API asks for the code without counting an attempt.
    this.mfa.status().then(
      ({ enabled }) => this.needsCode.set(enabled),
      () => undefined,
    );
  }

  protected readonly prove = async (proof: MfaProofRequest): Promise<void> => {
    const { currentPassword } = proof;
    const opening = this.openings();
    const action = this.action();
    const { id } = this.user();
    try {
      await this.act(action, id, this.needsCode() ? proof : { currentPassword }, opening);
    } catch (error) {
      if (!(error instanceof ApiError) || error instanceof SessionOverError) throw error;
      await this.failed(error, action, id, opening);
    }
  };

  private async act(
    action: AccountAction,
    id: string,
    proof: IdentityProofRequest,
    opening: number,
  ): Promise<void> {
    if (action === 'link') {
      const { link } = await this.admin.createPasswordLink(id, proof);
      // Closed meanwhile: nobody waits for it, and it must not show up the next time.
      if (opening === this.openings()) this.steps.show({ kind: 'link', link });
      this.tellChanged();
    } else {
      if (action === 'delete') await this.admin.delete(id, proof);
      else await this.admin.resetSecondFactor(id, proof);
      this.finish(action, opening);
    }
  }

  private async failed(
    error: ApiError,
    action: AccountAction,
    id: string,
    opening: number,
  ): Promise<void> {
    if (error.status === 404) return this.tellGone(error);
    if (OUTDATED.has(error.code)) {
      const { key, params } = errorMessage(error);
      this.close(opening);
      this.tellChanged();
      // Without the role the page says “No access”, which explains it.
      if (this.session.user()?.isInstanceAdmin) {
        this.toast.show(this.transloco.translate(key, params), { tone: 'danger' });
      }
      return;
    }
    if (error.code === ErrorCode.UNAUTHENTICATED) throw failure('admin.user.signedInAgain');
    // The factor was set up since the app has asked.
    if (error.fieldErrors['code']) this.needsCode.set(true);
    if (error.code !== null) throw error;
    if (action === 'link') throw failure('admin.action.link.lost');
    await this.settle(action, id, opening);
  }

  /** What became of an action whose answer got lost. */
  private async settle(
    action: Exclude<AccountAction, 'link'>,
    id: string,
    opening: number,
  ): Promise<void> {
    let user: AdminUserInfo;
    try {
      user = await this.admin.user(id);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return action === 'delete' ? this.finish(action, opening) : this.tellGone(error);
      }
      throw failure(`admin.action.${action}.unanswered`);
    }
    if (action === 'delete' || user.mfaEnabled) throw failure(`admin.action.${action}.notYet`);
    this.finish(action, opening);
  }

  private finish(action: AccountAction, opening: number): void {
    this.close(opening);
    if (action !== 'delete') this.tellChanged();
    else if (!this.destroyRef.destroyed) this.deleted.emit();
    this.toast.show(this.transloco.translate(`admin.action.${action}.done`), { tone: 'success' });
  }

  private close(opening: number): void {
    if (opening === this.openings() && !this.destroyRef.destroyed) this.open.set(false);
  }

  private tellChanged(): void {
    if (!this.destroyRef.destroyed) this.changed.emit();
  }

  private tellGone(error: ApiError): void {
    if (this.destroyRef.destroyed) return;
    this.open.set(false);
    this.gone.emit(error);
  }
}
