import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import type { BankInfo } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnAvatar } from '@manni2805/pane/avatar';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSheet } from '@manni2805/pane/sheet';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { bankInitials } from '../../building-blocks/bank-logo/bank-logo';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { OfflineBanner } from '../../building-blocks/offline-banner/offline-banner';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { BanksService } from '../../core/banks/banks.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { NotificationBell } from '../notifications/notification-bell';
import { BankSheet, type BankSheetData } from './bank-sheet';

/**
 * S17 · Banks & logos (`/settings/banks`, from S16): the banks of the catalogue with the own logo of
 * the active household or their initials. A row opens B27 for users who may change the logos; for the
 * other members, who see them as well, it opens nothing (ADR 0011).
 */
@Component({
  selector: 'ft-banks-page',
  imports: [
    LoadProblem,
    OfflineBanner,
    PageHeader,
    NotificationBell,
    PnAvatar,
    PnIconGroup,
    PnList,
    PnListRow,
    PnSkeleton,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header [title]="t('banks.title')" (navigate)="back()">
        <pn-icon-group pnTrailing [label]="t('banks.title')">
          <ft-notification-bell />
        </pn-icon-group>
      </ft-page-header>
      <div class="ft-page">
        @if (banks.list(); as list) {
          @if (!online()) {
            <ft-offline-banner />
          } @else if (banks.error(); as error) {
            <ft-load-problem [error]="error" (retry)="load()" />
          }
          @if (households.active(); as household) {
            <p class="ft-banks-about ft-muted ft-long-name">
              {{
                household.isPrivate
                  ? t('banks.aboutPrivate')
                  : t('banks.about', { name: household.name })
              }}
              @if (!banks.canChange()) {
                {{ t('banks.managersOnly') }}
              }
            </p>
          }
          <pn-list [footer]="t('banks.footer')">
            @for (bank of list; track bank.key) {
              @let source = t(bank.logoVersion ? 'banks.ownLogo' : 'banks.initials');
              @let logo = banks.logoOf(bank.key);
              @if (banks.canChange()) {
                <pn-list-row chevron [subtitle]="source" (click)="open(bank)">
                  <span pnTitle class="ft-row-title-wrap ft-long-name">{{ bank.name }}</span>
                  <pn-avatar pnIcon shape="square" [initials]="initials(bank.name)" [src]="logo" />
                </pn-list-row>
              } @else {
                <pn-list-row [subtitle]="source">
                  <span pnTitle class="ft-row-title-wrap ft-long-name">{{ bank.name }}</span>
                  <pn-avatar pnIcon shape="square" [initials]="initials(bank.name)" [src]="logo" />
                </pn-list-row>
              }
            }
          </pn-list>
        } @else if (banks.error(); as error) {
          <ft-load-problem [error]="error" (retry)="load()" (back)="back()" />
        } @else {
          <div [attr.aria-busy]="true">
            @if (skeleton()) {
              <pn-skeleton variant="block" height="240" />
            }
          </div>
        }
      </div>
    </ng-container>
  `,
})
export class BanksPage {
  protected readonly banks = inject(BanksService);
  protected readonly households = inject(HouseholdsService);
  protected readonly online = inject(Connectivity).online;
  private readonly router = inject(Router);
  private readonly sheet = inject(PnSheet);
  private readonly focus = inject(PageFocus);

  protected readonly initials = bankInitials;
  protected readonly skeleton = delayedLoading(
    computed(() => this.banks.list() === null && this.banks.error() === null),
  );

  constructor() {
    // Another member may have changed a logo since the lists were opened.
    this.load();
  }

  protected load(): void {
    void this.banks.load();
  }

  /** B27. */
  protected async open({ key, name }: BankInfo): Promise<void> {
    const householdId = this.households.activeId();
    if (householdId === null) return;
    const data: BankSheetData = { householdId, bankKey: key };
    await this.sheet.open(BankSheet, data, { title: name }).closed;
    // The row is no button any more if the right has gone meanwhile.
    this.focus.keep();
  }

  protected back(): void {
    void this.router.navigateByUrl('/settings');
  }
}
