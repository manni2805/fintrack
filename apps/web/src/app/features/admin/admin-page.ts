import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import type { AdminOverview, MfaStatusResponse } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBadge } from '@manni2805/pane/badge';
import { PnBanner } from '@manni2805/pane/banner';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { APP_VERSION } from '../../core/about';
import { AdminService } from '../../core/admin/admin.service';
import { type ApiError, toApiError } from '../../core/api/api-error';
import { MfaService } from '../../core/auth/mfa.service';
import { HOME_URL } from '../../core/auth/session.service';
import { FormatService } from '../../core/format/format.service';
import { Connectivity } from '../../core/network/connectivity';
import type { AsksBeforeLeaving } from '../../core/routing/may-leave.guard';
import { MfaSetUpSheet } from '../mfa/set-up-sheet';
import { NotificationBell } from '../notifications/notification-bell';
import { AdminRead } from './admin-read';
import { AdminState } from './admin-state';
import { CodeText } from './code-text';

interface Home {
  mfa: MfaStatusResponse;
  /** `null` if it could not be read. */
  overview: AdminOverview | null;
  problem: ApiError | null;
}

/**
 * S30 · Administration (`/admin`), the start for the one person who runs this FinTrack (ADR 0030):
 * the users (S31), the status (S34) and the version. A banner says that the check of the client address
 * has no effect (ADR 0020); another one offers to set up a second factor while there is none (B29).
 * Sign-up, log and handing the role on come with their own pages.
 *
 * The numbers and notes are one request. Without its answer the rows still lead to their pages.
 */
@Component({
  selector: 'ft-admin-page',
  imports: [
    AdminState,
    CodeText,
    LoadProblem,
    MfaSetUpSheet,
    NotificationBell,
    PageHeader,
    PnBadge,
    PnBanner,
    PnIconGroup,
    PnList,
    PnListRow,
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
        <ft-admin-state height="240" [read]="read" (back)="go(homeUrl)">
          @if (read.data(); as home) {
            @let overview = home.overview;
            @let deactivated = overview?.users.deactivated;
            @if (home.problem && online()) {
              <ft-load-problem noBack [error]="home.problem" (retry)="read.retry()" />
            }
            @if (overview?.notes.clientAddress) {
              <pn-banner
                tone="warning"
                [title]="t('admin.status.network.gateway.title')"
                [action]="{ label: t('admin.overview.gateway.action'), onClick: openStatus }"
              >
                <ft-code-text [text]="t('admin.overview.gateway.body')" />
              </pn-banner>
            }
            @if (!home.mfa.enabled) {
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
                [subtitle]="
                  deactivated ? t('admin.overview.deactivated', { n: deactivated }) : undefined
                "
                (click)="go('/admin/users')"
              >
                @if (overview) {
                  <span pnValue>{{ format.count(overview.users.total) }}</span>
                }
              </pn-list-row>
              <pn-list-row
                class="ft-row-sub-wrap"
                icon="server"
                chevron
                (click)="go('/admin/status')"
              >
                <span pnTitle class="ft-row-title-wrap">{{ t('admin.status.entry') }}</span>&ngsp;
                @if (notes(); as n) {
                  <pn-badge
                    pnSubtitle
                    [tone]="overview?.notes.clientAddress ? 'warning' : 'neutral'"
                    >{{ t('admin.overview.notes', { n }) }}</pn-badge
                  >
                } @else if (overview) {
                  <span pnSubtitle>{{ t('admin.overview.fine') }}</span>
                }
              </pn-list-row>
            </pn-list>
            <pn-list [header]="t('admin.version')" [footer]="t('admin.footer')">
              <pn-list-row icon="info" [title]="t('admin.versionOf', { version })" />
            </pn-list>
          }
        </ft-admin-state>
      </div>
      <!-- Not inside: its recovery codes must not go because the page reads something again. -->
      <ft-mfa-set-up-sheet
        [open]="setUpOpen()"
        (openChange)="setUpChanged($event)"
        (changed)="read.load()"
      />
    </ng-container>
  `,
})
export class AdminPage implements AsksBeforeLeaving {
  private readonly mfa = inject(MfaService);
  private readonly admin = inject(AdminService);
  private readonly router = inject(Router);
  private readonly focus = inject(PageFocus);
  private readonly setUp = viewChild(MfaSetUpSheet);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;

  protected readonly version = APP_VERSION;
  protected readonly homeUrl = HOME_URL;
  protected readonly read = new AdminRead<Home>(async () => {
    const overview = this.admin.overview().then(
      (data) => ({ overview: data, problem: null }),
      (error: unknown) => ({ overview: null, problem: toApiError(error) }),
    );
    return { mfa: await this.mfa.status(), ...(await overview) };
  });
  /** How many notes the status has. */
  protected readonly notes = computed(
    () => Object.values(this.read.data()?.overview?.notes ?? {}).filter(Boolean).length,
  );
  protected readonly setUpOpen = signal(false);

  /** Recovery codes that are not saved yet ask before they are lost. */
  async mayLeave(): Promise<boolean> {
    return (await this.setUp()?.mayLeave()) ?? true;
  }

  protected readonly openStatus = (): void => this.go('/admin/status');
  protected readonly openSetUp = (): void => this.setUpOpen.set(true);

  protected setUpChanged(open: boolean): void {
    this.setUpOpen.set(open);
    // The banner with the button that opened it is gone once the second factor is on.
    if (!open) this.focus.keep();
  }

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }
}
