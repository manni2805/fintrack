import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { AdminUserSummary } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnAvatar } from '@manni2805/pane/avatar';
import { PnBadge } from '@manni2805/pane/badge';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnI18n } from '@manni2805/pane/core';
import { PnIconButton } from '@manni2805/pane/icon-button';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSearchField } from '@manni2805/pane/search-field';
import { PnTooltip } from '@manni2805/pane/tooltip';
import { bankInitials } from '../../building-blocks/bank-logo/bank-logo';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { AdminService } from '../../core/admin/admin.service';
import { SessionService } from '../../core/auth/session.service';
import { FormatService } from '../../core/format/format.service';
import { NotificationBell } from '../notifications/notification-bell';
import { AdminRead } from './admin-read';
import { AdminState } from './admin-state';
import { CreateInvitationSheet } from './create-invitation-sheet';
import { findUsers, sortUsers } from './user-list';

/**
 * S31 · Users (`/admin/users`): every account of the instance, with a search, and “Invite person”
 * (B35). The browser searches and sorts, so what is typed never gets into an address or a log, and it
 * is gone with the page.
 */
@Component({
  selector: 'ft-users-page',
  imports: [
    AdminState,
    CreateInvitationSheet,
    NotificationBell,
    PageHeader,
    PnAvatar,
    PnBadge,
    PnEmptyState,
    PnIconButton,
    PnIconGroup,
    PnList,
    PnListRow,
    PnSearchField,
    PnTooltip,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header [title]="t('admin.users.title')" (navigate)="go('/admin')">
        <pn-icon-group pnTrailing [label]="t('admin.users.title')">
          <ft-notification-bell />
          @if (mayInvite()) {
            <pn-tooltip side="start" [label]="t('admin.invite.person')">
              <button
                pnIconButton
                variant="plain"
                icon="plus"
                aria-haspopup="dialog"
                [label]="t('admin.invite.person')"
                (click)="inviting.set(true)"
              ></button>
            </pn-tooltip>
          }
        </pn-icon-group>
      </ft-page-header>
      <div class="ft-page">
        <ft-admin-state height="320" [read]="users" (back)="go('/admin')">
          @if (users.data()) {
            <pn-search-field
              autocomplete="off"
              name="user-search"
              [placeholder]="t('admin.users.searchPlaceholder')"
              [aria-label]="t('admin.users.search')"
              [(value)]="query"
            />
            <!-- There before the text comes, or a screen reader does not say it. -->
            <p class="ft-visually-hidden" role="status">
              @if (searching()) {
                {{ t('admin.users.found', { n: found().length }) }}
              }
            </p>
            @if (found().length > 0) {
              <pn-list>
                @for (user of found(); track user.id) {
                  <pn-list-row class="ft-user-row" chevron (click)="go('/admin/users/' + user.id)">
                    <pn-avatar pnIcon size="sm" [initials]="initials(user.name)" />
                    <span pnTitle class="ft-row-title-wrap ft-long-name">{{
                      user.name
                    }}</span>&ngsp;
                    <span pnSubtitle class="ft-user-lines">
                      <span class="ft-user-line ft-user-address">{{ user.email }}</span>&ngsp;
                      <span class="ft-user-line">
                        {{
                          user.lastSignInAt
                            ? t('admin.users.signedIn', { when: format.asOf(user.lastSignInAt) })
                            : t('admin.users.neverSignedIn')
                        }}
                        @if (user.mfaEnabled) {
                          · {{ t('admin.users.mfaOn') }}
                        }</span
                      >&ngsp;
                      @if (user.isInstanceAdmin || user.deactivated) {
                        <span class="ft-user-badges">
                          @if (user.isInstanceAdmin) {
                            <pn-badge tone="accent">{{ t('admin.users.administrator') }}</pn-badge>
                          }
                          @if (user.deactivated) {
                            <pn-badge tone="warning">{{ t('admin.users.deactivated') }}</pn-badge>
                          }
                        </span>
                      }
                    </span>
                  </pn-list-row>
                }
              </pn-list>
            } @else {
              <pn-empty-state icon="users" [title]="t('admin.users.none.title')">
                {{ t('admin.users.none.body') }}
              </pn-empty-state>
            }
            <ft-create-invitation-sheet [(open)]="inviting" />
          }
        </ft-admin-state>
      </div>
    </ng-container>
  `,
})
export class UsersPage {
  private readonly admin = inject(AdminService);
  private readonly router = inject(Router);
  private readonly locale = inject(PnI18n).locale;
  protected readonly format = inject(FormatService);
  protected readonly initials = bankInitials;

  protected readonly users = new AdminRead<AdminUserSummary[]>(() => this.admin.users());
  private readonly config = inject(SessionService).config;
  /** While sign-up is closed, an invitation would not help. */
  protected readonly mayInvite = computed(
    () => this.users.data() !== null && this.config()?.registrationMode !== 'closed',
  );
  /** B35. */
  protected readonly inviting = signal(false);
  protected readonly query = signal('');
  protected readonly searching = computed(() => this.query().trim() !== '');
  private readonly sorted = computed(() => sortUsers(this.users.data() ?? [], this.locale()));
  protected readonly found = computed(() => findUsers(this.sorted(), this.query(), this.locale()));

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }
}
