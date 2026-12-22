import { ChangeDetectionStrategy, Component, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { APP_VERSION } from '../../core/about';
import { MfaService } from '../../core/auth/mfa.service';
import { HOME_URL, SessionService } from '../../core/auth/session.service';
import type { AsksBeforeLeaving } from '../../core/routing/may-leave.guard';
import { MfaSetUpSheet } from '../mfa/set-up-sheet';
import { NotificationBell } from '../notifications/notification-bell';
import { AdminRead } from './admin-read';
import { AdminState } from './admin-state';
import { TransferSheet } from './transfer-sheet';

/**
 * S30 · Administration (`/admin`), the start for the one person who runs this FinTrack (ADR 0030):
 * the users (S31), who can sign up (S33), the log (S35), the version and handing the role on (B38).
 * While the administrator has no second factor, a banner offers to set it up (B29). Status comes with
 * its own page.
 */
@Component({
  selector: 'ft-admin-page',
  imports: [
    AdminState,
    MfaSetUpSheet,
    NotificationBell,
    PageHeader,
    PnBanner,
    PnIconGroup,
    PnList,
    PnListRow,
    TransferSheet,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header inSidebar [title]="t('admin.title')" (navigate)="go('/more')">
        <pn-icon-group pnTrailing [label]="t('admin.title')">
          <ft-notification-bell />
        </pn-icon-group>
      </ft-page-header>
      <div class="ft-page">
        <ft-admin-state height="160" [read]="mfa" (back)="go(homeUrl)">
          @if (mfa.data(); as status) {
            @if (!status.enabled) {
              <pn-banner
                tone="warning"
                [title]="t('admin.secure.title')"
                [action]="{ label: t('admin.secure.action'), onClick: openSetUp }"
              >
                {{ t('admin.secure.body') }}
              </pn-banner>
            }
            <pn-list>
              <pn-list-row
                icon="users"
                chevron
                [title]="t('admin.users.title')"
                (click)="go('/admin/users')"
              />
              @let mode = config()?.registrationMode;
              <pn-list-row
                icon="user-plus"
                chevron
                [title]="t('admin.registration.title')"
                [subtitle]="mode && t('admin.registration.mode.' + mode)"
                (click)="go('/admin/registration')"
              />
              <pn-list-row
                icon="history"
                chevron
                [title]="t('admin.log.title')"
                [subtitle]="t('admin.log.hint')"
                (click)="go('/admin/log')"
              />
            </pn-list>
            <pn-list [header]="t('admin.version')">
              <pn-list-row icon="info" [title]="t('admin.versionOf', { version })" />
            </pn-list>
            <pn-list [header]="t('admin.role')" [footer]="t('admin.footer')">
              <pn-list-row icon="arrow-left-right" chevron (click)="transferOpen.set(true)"
                ><span pnTitle class="ft-row-title-wrap">{{
                  t('admin.transfer.title')
                }}</span></pn-list-row
              >
            </pn-list>
          }
        </ft-admin-state>
      </div>
      <!-- Not inside: its recovery codes must not go because the page reads something again. -->
      <ft-mfa-set-up-sheet
        [open]="setUpOpen()"
        (openChange)="setUpChanged($event)"
        (changed)="mfa.load()"
      />
      <!-- Not inside either: it still has to end the transfer when the content has gone with the role. -->
      <ft-transfer-sheet
        [(open)]="transferOpen"
        [mfaEnabled]="mfa.data()?.enabled ?? false"
        (setUp)="setUpInstead()"
        (mfaMissing)="mfa.load()"
      />
    </ng-container>
  `,
})
export class AdminPage implements AsksBeforeLeaving {
  private readonly service = inject(MfaService);
  private readonly router = inject(Router);
  private readonly focus = inject(PageFocus);
  protected readonly config = inject(SessionService).config;
  private readonly setUp = viewChild(MfaSetUpSheet);

  protected readonly version = APP_VERSION;
  protected readonly homeUrl = HOME_URL;
  protected readonly mfa = new AdminRead(() => this.service.status());
  protected readonly setUpOpen = signal(false);
  protected readonly transferOpen = signal(false);

  /** Recovery codes that are not saved yet ask before they are lost. */
  async mayLeave(): Promise<boolean> {
    return (await this.setUp()?.mayLeave()) ?? true;
  }

  protected readonly openSetUp = (): void => this.setUpOpen.set(true);

  /** B38 needs a second factor. */
  protected setUpInstead(): void {
    this.transferOpen.set(false);
    this.openSetUp();
  }

  protected setUpChanged(open: boolean): void {
    this.setUpOpen.set(open);
    // The banner with the button that opened it is gone once the second factor is on.
    if (!open) this.focus.keep();
  }

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }
}
