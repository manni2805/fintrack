import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnList, PnListRow } from '@manni2805/pane';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { SessionService } from '../../core/auth/session.service';

/**
 * S14 · More (the start page until S01 exists): the profile row and "Settings". The group
 * "Manage" with the household comes with the households slice, "Instance" with the admin screens.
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
  private readonly router = inject(Router);

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }
}
