import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { SessionService } from '../../core/auth/session.service';
import { HouseholdsService } from '../../core/households/households.service';

/**
 * S14 · More (phone only; the sidebar has its entries from 840 px): the profile row, "Manage" with the active
 * household (S13) and "Settings". "Instance" comes with the admin screens.
 */
@Component({
  selector: 'ft-more-page',
  imports: [PageHeader, PnList, PnListRow, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header large [title]="t('nav.more')" />
      <div class="ft-page">
        @if (session.user(); as user) {
          <pn-list>
            <pn-list-row
              icon="user"
              [title]="user.name"
              [subtitle]="user.email"
              chevron
              (click)="go('/profile')"
            />
          </pn-list>
        }
        <pn-list [header]="t('more.manage')">
          <pn-list-row
            icon="home"
            [title]="t('nav.household')"
            [subtitle]="activeName() ?? t('household.privateName')"
            chevron
            (click)="go('/household')"
          />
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
  /** The active household's own name; `null` for the untouched private household. */
  protected readonly activeName = computed(() => this.households.active()?.name ?? null);

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }
}
