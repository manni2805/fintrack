import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnAvatar } from '@manni2805/pane/avatar';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { bankInitials } from '../../building-blocks/bank-logo/bank-logo';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { SessionService } from '../../core/auth/session.service';
import { HouseholdsService } from '../../core/households/households.service';
import { NotificationBell } from '../notifications/notification-bell';

/**
 * S14 · More (phone only; the sidebar has its entries from 840 px): the profile row, "Manage" with the active
 * household (S13) and, for the administrator of the instance, "Administration" (S30), and "Settings".
 */
@Component({
  selector: 'ft-more-page',
  imports: [
    NotificationBell,
    PageHeader,
    PnAvatar,
    PnIconGroup,
    PnList,
    PnListRow,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header large [title]="t('nav.more')">
        <pn-icon-group pnTrailing [label]="t('nav.more')">
          <ft-notification-bell />
        </pn-icon-group>
      </ft-page-header>
      <div class="ft-page">
        @if (session.user(); as user) {
          <pn-list>
            <pn-list-row
              [title]="user.name"
              [subtitle]="user.email"
              chevron
              (click)="go('/profile')"
            >
              <pn-avatar pnIcon size="sm" [initials]="initials(user.name)" />
            </pn-list-row>
          </pn-list>
        }
        <pn-list [header]="t('more.manage')">
          <pn-list-row icon="users" [title]="t('nav.household')" chevron (click)="go('/household')">
            <span pnValue>{{ activeName() ?? t('household.privateName') }}</span>
          </pn-list-row>
          @if (session.user()?.isInstanceAdmin) {
            <pn-list-row icon="sliders" [title]="t('admin.title')" chevron (click)="go('/admin')" />
          }
        </pn-list>
        <pn-list [header]="t('more.app')">
          <pn-list-row
            icon="settings"
            [title]="t('nav.settings')"
            chevron
            (click)="go('/settings')"
          />
        </pn-list>
      </div>
    </ng-container>
  `,
})
export class MorePage {
  protected readonly session = inject(SessionService);
  private readonly households = inject(HouseholdsService);
  private readonly router = inject(Router);
  protected readonly initials = bankInitials;
  /** The active household's own name; `null` for the untouched private household. */
  protected readonly activeName = computed(() => this.households.active()?.name ?? null);

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }
}
