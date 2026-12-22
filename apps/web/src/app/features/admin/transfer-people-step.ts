import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import type { AdminUserSummary } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnAvatar } from '@manni2805/pane/avatar';
import { PnBanner } from '@manni2805/pane/banner';
import { PnI18n } from '@manni2805/pane/core';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { bankInitials } from '../../building-blocks/bank-logo/bank-logo';
import { isFocusLost } from '../../building-blocks/page-focus/page-focus';
import { AdminService } from '../../core/admin/admin.service';
import type { Message } from '../../core/api/error-message';
import { focusStep } from '../mfa/focus-step';
import { AdminRead } from './admin-read';
import { AdminState } from './admin-state';
import { canBecomeAdministrator, sortForTransfer } from './user-list';

/**
 * B38 · Who should become the administrator: all other users, read each time this step opens. Those
 * that cannot be chosen stay in the list and say why, in place of their address. The question has the
 * focus, also after “Retry”.
 */
@Component({
  selector: 'ft-transfer-people-step',
  imports: [AdminState, PnAvatar, PnBanner, PnEmptyState, PnList, PnListRow, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ft-form" *transloco="let t">
      @if (reason(); as message) {
        <pn-banner id="ft-transfer-reason" tone="danger">{{
          t(message.key, message.params)
        }}</pn-banner>
      }
      <h3
        #question
        class="t-headline ft-step-question"
        tabindex="-1"
        [attr.aria-describedby]="reason() ? 'ft-transfer-reason' : null"
      >
        {{ t('admin.transfer.question') }}
      </h3>
      <ft-admin-state height="160" [read]="users" (back)="back.emit()">
        @if (people(); as list) {
          @if (list.length > 0) {
            <pn-list [footer]="t('admin.transfer.footer')">
              @for (user of list; track user.id) {
                @if (canBecome(user)) {
                  <pn-list-row class="ft-user-row" chevron (click)="chosen.emit(user)">
                    <pn-avatar pnIcon size="sm" [initials]="initials(user.name)" />
                    <span pnTitle class="ft-row-title-wrap ft-long-name">{{
                      user.name
                    }}</span>&ngsp;
                    <span pnSubtitle class="ft-user-lines">
                      <span class="ft-user-line ft-user-address">{{ user.email }}</span>
                    </span>
                  </pn-list-row>
                } @else {
                  <!-- Not Pane's disabled row, which fades the reason as well. -->
                  <pn-list-row class="ft-user-row" aria-disabled="true">
                    <pn-avatar
                      pnIcon
                      size="sm"
                      class="ft-unavailable"
                      [initials]="initials(user.name)"
                    />
                    <span pnTitle class="ft-row-title-wrap ft-long-name ft-unavailable">{{
                      user.name
                    }}</span>&ngsp;
                    <span pnSubtitle>{{
                      t(user.deactivated ? 'admin.users.deactivated' : 'admin.transfer.withoutMfa')
                    }}</span>
                  </pn-list-row>
                }
              }
            </pn-list>
          } @else {
            <pn-empty-state icon="users" [title]="t('admin.transfer.none.title')">
              {{ t('admin.transfer.none.body') }}
            </pn-empty-state>
          }
        }
      </ft-admin-state>
    </div>
  `,
})
export class TransferPeopleStep {
  /** Why the user is here again. */
  readonly reason = input<Message>();
  readonly chosen = output<AdminUserSummary>();
  /** There is nothing to choose from, as the list cannot be read. */
  readonly back = output();

  private readonly admin = inject(AdminService);
  private readonly locale = inject(PnI18n).locale;
  private readonly document = inject(DOCUMENT);
  private readonly question = viewChild.required<ElementRef<HTMLElement>, ElementRef<HTMLElement>>(
    'question',
    {
      read: ElementRef,
    },
  );
  protected readonly initials = bankInitials;
  protected readonly canBecome = canBecomeAdministrator;
  protected readonly users = new AdminRead<AdminUserSummary[]>(() => this.admin.users());
  protected readonly people = computed(() => {
    const users = this.users.data();
    return users && sortForTransfer(users, this.locale());
  });

  constructor() {
    focusStep(() => this.question().nativeElement);
    const injector = inject(Injector);
    effect(() => {
      this.users.data();
      this.users.error();
      // “Retry” has gone with the error. After `AdminRead`, which only knows the title of the page.
      afterNextRender(() => setTimeout(() => this.keepFocus()), { injector });
    });
  }

  private keepFocus(): void {
    if (isFocusLost(this.document)) this.question().nativeElement.focus();
  }
}
