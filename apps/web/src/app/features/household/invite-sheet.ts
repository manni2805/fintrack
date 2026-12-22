import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import type { HouseholdDetail, HouseholdInvitationCreateRequest } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnFieldGroup } from '@manni2805/pane/field-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { type PnSegmentedOption, PnSegmented } from '@manni2805/pane/segmented';
import { PN_SHEET_DATA, PnSheetOffline, PnSheetRef } from '@manni2805/pane/sheet';
import { PnSwitch } from '@manni2805/pane/switch';
import { PnTextField } from '@manni2805/pane/text-field';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { type Message, fieldMessages } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { ADMIN_HINT, accountHint } from './account-hint';
import { HouseholdFeedback, invitationError, isGone } from './household-feedback';
import { InvitationLink } from './invitation-link';
import { LanguageService } from '../../i18n/language.service';

export interface InviteSheetData {
  household: HouseholdDetail;
  /** Whether somebody without an account may create one with it; `null` while unknown. */
  signupAllowed: boolean | null;
}

type Via = 'email' | 'link';

let nextId = 0;

/**
 * B20 · Invite person (admins of a shared household), a sheet opened with `PnSheet.open()`. "By
 * e-mail" exists only when the instance has mail (`mailEnabled` of `GET /api/config`); otherwise
 * the invitation is a link. The switch "Can edit" sets the invitee's permission. A link is shown
 * once with "Copy link" (`ft-invitation-link`); an e-mail invitation closes with a toast. The
 * sheet closes with `true` once an invitation exists, so S13 lists it. Field errors (`email:
 * MAIL_DISABLED`, an invalid address) appear at the field, other failures above the buttons;
 * offline the primary action is disabled with the offline line. Where the person needs a user account
 * first, the administrator gets from here to an invitation to FinTrack.
 */
@Component({
  selector: 'ft-invite-sheet',
  imports: [
    InvitationLink,
    PnBanner,
    PnButton,
    PnFieldGroup,
    PnList,
    PnListRow,
    PnSegmented,
    PnSheetOffline,
    PnSwitch,
    PnTextField,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      @if (link(); as created) {
        <ft-invitation-link
          [link]="created"
          [signupAllowed]="data.signupAllowed"
          (done)="ref.close(true)"
        />
      } @else {
        <form class="ft-form" novalidate (submit)="send($event)">
          <p class="t-body">{{ t('household.invite.to', { name: data.household.name }) }}</p>
          @if (accountHint(); as hint) {
            <p class="t-footnote ft-muted">{{ t(hint) }}</p>
            @if (hint === adminHint) {
              <button
                pnButton
                variant="plain"
                size="lg"
                block
                type="button"
                [disabled]="!online()"
                [attr.aria-describedby]="online() ? null : offlineId"
                (click)="inviteToFinTrack()"
              >
                {{ t('admin.invite.title') }}
              </button>
            }
          }
          @if (mailEnabled()) {
            <pn-field-group
              [label]="t('household.invite.type')"
              [hint]="
                t(via() === 'email' ? 'household.invite.emailHint' : 'household.invite.linkHint')
              "
            >
              <pn-segmented
                [label]="t('household.invite.type')"
                [options]="options()"
                [value]="via()"
                (valueChange)="via.set($event === 'email' ? 'email' : 'link')"
              />
            </pn-field-group>
          } @else {
            <p class="t-footnote ft-muted">{{ t('household.invite.linkHint') }}</p>
          }
          @if (via() === 'email') {
            @let emailError = errors()['email'];
            <pn-text-field
              name="email"
              type="email"
              autocomplete="off"
              [label]="t('auth.field.email')"
              placeholder="name@example.com"
              [error]="emailError ? t(emailError.key, emailError.params) : undefined"
              [(value)]="email"
            />
          }
          <pn-list>
            <pn-list-row
              [title]="t('household.canEdit')"
              [subtitle]="t('household.invite.canEditHint')"
            >
              <pn-switch pnTrailing [label]="t('household.canEdit')" [(checked)]="canEdit" />
            </pn-list-row>
          </pn-list>
          <div class="pn-sheet-actions">
            @if (!online()) {
              <p pnSheetOffline [id]="offlineId">{{ t('offline.sheetHint') }}</p>
            }
            @if (formError(); as error) {
              <pn-banner tone="danger" [title]="t('error.notSaved.title')">
                {{ t(error.key, error.params) }}
              </pn-banner>
            }
            <button
              pnButton
              type="submit"
              variant="filled"
              size="lg"
              block
              [loading]="showBusy()"
              [disabled]="busy() || !online()"
              [attr.aria-describedby]="online() ? null : offlineId"
            >
              {{ t(via() === 'email' ? 'household.invite.send' : 'household.invite.createLink') }}
            </button>
          </div>
        </form>
      }
    </ng-container>
  `,
})
export class InviteSheet {
  protected readonly data = inject(PN_SHEET_DATA) as InviteSheetData;
  protected readonly ref = inject(PnSheetRef<boolean>);
  private readonly router = inject(Router);
  private readonly households = inject(HouseholdsService);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly session = inject(SessionService);
  private readonly transloco = inject(TranslocoService);
  protected readonly online = inject(Connectivity).online;
  protected readonly offlineId = `ft-invite-offline-${++nextId}`;

  protected readonly mailEnabled = computed(() => this.session.config()?.mailEnabled === true);
  protected readonly accountHint = accountHint(() => this.data.signupAllowed);
  protected readonly adminHint = ADMIN_HINT;
  protected readonly via = signal<Via>(this.mailEnabled() ? 'email' : 'link');
  private readonly language = inject(LanguageService);
  /** The two kinds; they follow a language switch while the sheet is open. */
  protected readonly options = computed<PnSegmentedOption[]>(() => {
    this.language.lang();
    return [
      { value: 'email', label: this.transloco.translate('household.invite.byEmail') },
      { value: 'link', label: this.transloco.translate('household.invite.byLink') },
    ];
  });
  protected readonly email = signal('');
  protected readonly canEdit = signal(false);
  protected readonly link = signal<string | null>(null);
  private readonly focusError = errorFocus();
  protected readonly errors = signal<Record<string, Message>>({});
  protected readonly formError = signal<Message | null>(null);
  protected readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);

  constructor() {
    const subscription = this.session.ended.subscribe(() => this.ref.close());
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  /** To S33 with B35. The address says nothing about it, so a reload does not open the sheet again. */
  protected inviteToFinTrack(): void {
    this.ref.close();
    void this.router.navigateByUrl('/admin/registration', { info: { createInvitation: true } });
  }

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online()) return;
    this.errors.set({});
    this.formError.set(null);
    const body: HouseholdInvitationCreateRequest = { canEdit: this.canEdit() };
    if (this.via() === 'email') body.email = this.email().trim();
    this.busy.set(true);
    try {
      const created = await this.households.invite(this.data.household.id, body);
      if (created.via === 'link' && created.link !== null) {
        this.link.set(created.link);
      } else {
        this.feedback.done('household.invite.sent');
        this.ref.close(true);
      }
    } catch (error) {
      if (isGone(error)) {
        await this.feedback.gone();
        this.ref.close();
        return;
      }
      const fields = fieldMessages(error);
      // Only the e-mail field is shown (and only for "By email"); any other field error goes above.
      if (this.via() === 'email' && fields['email']) this.errors.set({ email: fields['email'] });
      else this.formError.set(invitationError(error));
      this.focusError();
    } finally {
      this.busy.set(false);
    }
  }
}
