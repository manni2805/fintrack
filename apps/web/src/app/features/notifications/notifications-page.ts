import { ChangeDetectionStrategy, Component, ElementRef, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import type { NotificationInfo } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBadge } from '@manni2805/pane/badge';
import { PnButton } from '@manni2805/pane/button';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnToast } from '@manni2805/pane/toast';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { OfflineBanner } from '../../building-blocks/offline-banner/offline-banner';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { SessionOverError } from '../../core/api/api-error';
import { errorMessage } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { FormatService } from '../../core/format/format.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { readAgain } from '../../core/network/read-again';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { LanguageService } from '../../i18n/language.service';
import { NotificationLink } from './notification-link';
import { NotificationTexts } from './notification-texts';

/** A row of S18. */
interface Row {
  item: NotificationInfo;
  title: string;
  body: string;
  /** `08:46 Uhr` / `08:46`, and the household when the user has more than one. */
  meta: string;
  unread: boolean;
}

/** The notifications of one day. */
interface Day {
  key: string;
  title: string;
  rows: Row[];
}

/** The local calendar day of a moment, `YYYY-MM-DD`. */
const dayOf = (moment: string): string => {
  const date = new Date(moment);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/**
 * S18 · Notifications: the notifications of all the user's households, newest first, grouped by day
 * (Today, Yesterday, then the date), with “n unread” above them. A row shows the title, the text,
 * the time with the household and “New” while unread, and one of the administration also its icon. It
 * opens what the notification is about (`NotificationLink`). “Mark all as read” sits in the header while something is unread; offline it
 * is disabled and the banner says why (ADR 0014). Empty: Z13 with “Set up notifications” (S19).
 * The list is the one of `NotificationsService`, which the bell shares; it is read again when the
 * page opens and is not kept for offline reading beyond the session.
 */
@Component({
  selector: 'ft-notifications-page',
  imports: [
    LoadProblem,
    OfflineBanner,
    PageHeader,
    PnBadge,
    PnButton,
    PnEmptyState,
    PnList,
    PnListRow,
    PnSectionHeader,
    PnSkeleton,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header [title]="t('nav.notifications')" (navigate)="back()">
        @if (unread() > 0) {
          <button
            pnTrailing
            pnButton
            variant="plain"
            type="button"
            [disabled]="!online()"
            (click)="markAll()"
          >
            {{ t('notifications.markAllRead') }}
          </button>
        }
      </ft-page-header>
      <div class="ft-page">
        @if (days(); as shown) {
          @if (!online()) {
            <ft-offline-banner />
          } @else if (service.error(); as problem) {
            <ft-load-problem [error]="problem" (retry)="load()" />
          }
          @if (shown.length === 0) {
            <pn-empty-state icon="bell" [title]="t('empty.notifications.title')">
              {{ t('empty.notifications.body') }}
              <button pnButton pnAction variant="tinted" type="button" (click)="setUp()">
                {{ t('notifications.setUp') }}
              </button>
            </pn-empty-state>
          } @else {
            <p class="t-subhead ft-muted ft-notifications-unread">
              {{ t('notifications.unread', { n: unread() }) }}
            </p>
            @for (day of shown; track day.key) {
              <section>
                <pn-section-header [title]="day.title" />
                <pn-list>
                  @for (row of day.rows; track row.item.id) {
                    <pn-list-row
                      class="ft-notification-row"
                      [chevron]="link.leads(row.item)"
                      [icon]="row.item.kind === 'admin' ? 'sliders' : undefined"
                      [attr.data-id]="row.item.id"
                      (click)="link.open(row.item)"
                    >
                      <span pnTitle class="ft-row-title-wrap ft-long-name">{{ row.title }}</span>
                      <!-- Spaces Angular keeps, so the name of the row reads “title text time New”. -->
                      <span pnSubtitle
                        >&ngsp;
                        @if (row.item.kind === 'admin') {
                          <span class="ft-visually-hidden">{{ t('admin.title') }}</span>&ngsp;
                        }
                        <span class="ft-notification-text">{{ row.body }}</span>&ngsp;<span
                          class="ft-notification-meta"
                          >{{ row.meta }}</span
                        ></span
                      >
                      @if (row.unread) {
                        <span pnValue
                          >&ngsp;<pn-badge tone="accent">{{
                            t('notifications.new')
                          }}</pn-badge></span
                        >
                      }
                    </pn-list-row>
                  }
                </pn-list>
              </section>
            }
          }
        } @else if (service.error(); as problem) {
          <ft-load-problem [error]="problem" (retry)="load()" (back)="back()" />
        } @else {
          <div [attr.aria-busy]="true">
            @if (skeleton()) {
              <pn-skeleton variant="block" height="160" />
            }
          </div>
        }
      </div>
    </ng-container>
  `,
})
export class NotificationsPage {
  protected readonly service = inject(NotificationsService);
  protected readonly link = inject(NotificationLink);
  protected readonly online = inject(Connectivity).online;
  private readonly texts = inject(NotificationTexts);
  private readonly session = inject(SessionService);
  private readonly format = inject(FormatService);
  private readonly households = inject(HouseholdsService);
  private readonly transloco = inject(TranslocoService);
  private readonly toast = inject(PnToast);
  private readonly focus = inject(PageFocus);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly language = inject(LanguageService);
  private marking = false;

  protected readonly unread = this.service.unreadCount;
  protected readonly skeleton = delayedLoading(
    computed(() => this.service.items() === null && this.service.error() === null),
  );

  /** The household of each row, by its id; the private one by its default name. */
  private readonly householdNames = computed(() => {
    const known = this.households.households();
    if (known.length < 2) return null;
    this.language.lang();
    const privateName = this.transloco.translate<string>('household.privateName');
    return new Map(known.map(({ id, name }) => [id, name ?? privateName]));
  });

  protected readonly days = computed<Day[] | null>(() => {
    const items = this.service.items();
    if (!items) return null;
    const names = this.householdNames();
    // A household activity about the reader speaks to them.
    const reader = this.session.user()?.id;
    const days: Day[] = [];
    for (const item of items) {
      const key = dayOf(item.createdAt);
      let day = days.at(-1);
      if (day?.key !== key) {
        day = { key, title: this.format.relativeDay(key), rows: [] };
        days.push(day);
      }
      const household = item.householdId === null ? undefined : names?.get(item.householdId);
      const time = this.format.time(item.createdAt);
      day.rows.push({
        item,
        ...this.texts.text(item, reader),
        meta: household ? `${time} · ${household}` : time,
        unread: item.readAt === null,
      });
    }
    return days;
  });

  constructor() {
    readAgain(() => void this.load());
    void this.load();
  }

  protected async load(): Promise<void> {
    await this.service.load();
    if (!this.service.items()) return;
    this.link.placeFocus(this.host);
  }

  /** “Mark all as read”; the button goes with the last unread one, so the title takes the focus. */
  protected async markAll(): Promise<void> {
    if (this.marking) return;
    this.marking = true;
    try {
      await this.service.markAllRead();
    } catch (error) {
      if (error instanceof SessionOverError) return;
      const message = errorMessage(error);
      this.toast.show(this.transloco.translate(message.key, message.params), { tone: 'danger' });
    } finally {
      this.marking = false;
    }
    this.focus.keep();
  }

  protected setUp(): void {
    void this.router.navigateByUrl('/settings/notifications');
  }

  protected back(): void {
    void this.link.leave();
  }
}
