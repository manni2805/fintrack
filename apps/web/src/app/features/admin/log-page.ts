import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import type { AdminLogEntry } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { PageFocus, isFocusLost } from '../../building-blocks/page-focus/page-focus';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { byDay } from '../../core/format/by-day';
import { FormatService } from '../../core/format/format.service';
import { Connectivity } from '../../core/network/connectivity';
import { NotificationBell } from '../notifications/notification-bell';
import { AdminState } from './admin-state';
import { LogEntrySheet } from './log-entry-sheet';
import { eventOf, personOf } from './log-events';
import { LogReader } from './log-reader';

/**
 * S35 · Log (`/admin/log`): who signed in, what failed and what was changed about accounts and
 * access, newest first and by day (ADR 0030). A row opens all of the event (B37). Nothing of it is
 * kept on the device.
 */
@Component({
  selector: 'ft-log-page',
  imports: [
    AdminState,
    LoadProblem,
    LogEntrySheet,
    NotificationBell,
    PageHeader,
    PnButton,
    PnEmptyState,
    PnIconGroup,
    PnList,
    PnListRow,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header [title]="t('admin.log.title')" (navigate)="go('/admin')">
        <pn-icon-group pnTrailing [label]="t('admin.log.title')">
          <ft-notification-bell />
        </pn-icon-group>
      </ft-page-header>
      <div class="ft-page">
        <ft-admin-state height="320" hintId="ft-log-offline" [read]="log" (back)="go('/admin')">
          @if (log.data(); as data) {
            @for (group of days(); track group.day) {
              <pn-list [header]="format.relativeDay(group.day)">
                @for (entry of group.items; track entry.id) {
                  @let event = eventOf(entry.action);
                  @let person = personOf(entry);
                  <pn-list-row
                    class="ft-log-row"
                    chevron
                    [icon]="event.icon"
                    [iconColor]="event.failed ? 'warning' : undefined"
                    (click)="show(entry)"
                  >
                    <!-- Spaces Angular keeps, so the row reads “event person time”. -->
                    @if (event.title) {
                      <span pnTitle class="ft-row-title-wrap ft-long-name">{{
                        t('admin.log.event.' + event.title)
                      }}</span>
                    } @else {
                      <span pnTitle class="ft-row-title-wrap ft-long-name" translate="no">{{
                        entry.action
                      }}</span>
                    }
                    @if (person) {
                      <span pnSubtitle class="ft-long-name"
                        >&ngsp;{{
                          'name' in person ? person.name : t('admin.log.who.' + person.key)
                        }}</span
                      >
                    }
                    <span pnValue>&ngsp;{{ format.clock(entry.occurredAt) }}</span>
                  </pn-list-row>
                }
              </pn-list>
            } @empty {
              <pn-empty-state icon="history" [title]="t('admin.log.none.title')">
                {{ t('admin.log.none.body') }}
              </pn-empty-state>
            }
            <!-- Below the entries: there the next ones are missing. -->
            @if (reader.moreError(); as error) {
              <ft-load-problem
                noBack
                offlineText="admin.offline"
                [error]="error"
                (retry)="more()"
              />
            } @else if (data.nextCursor) {
              <button
                #moreButton
                pnButton
                variant="tinted"
                size="lg"
                block
                type="button"
                [loading]="showLoadingMore()"
                [disabled]="!online()"
                [attr.aria-describedby]="online() ? null : 'ft-log-offline'"
                (click)="more()"
              >
                {{ t('admin.log.more') }}
              </button>
            }
            <p class="t-footnote ft-muted ft-log-note">{{ t('admin.log.note') }}</p>
            @if (shown(); as entry) {
              <ft-log-entry-sheet [entry]="entry" [(open)]="sheetOpen" />
            }
          }
        </ft-admin-state>
      </div>
    </ng-container>
  `,
})
export class LogPage {
  private readonly router = inject(Router);
  private readonly focus = inject(PageFocus);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly moreButton = viewChild('moreButton', { read: ElementRef<HTMLElement> });
  protected readonly online = inject(Connectivity).online;
  protected readonly format = inject(FormatService);
  protected readonly eventOf = eventOf;
  protected readonly personOf = personOf;

  protected readonly reader = new LogReader();
  protected readonly log = this.reader.log;
  protected readonly showLoadingMore = delayedLoading(
    this.reader.loadingMore,
    LOADING_DELAY.button,
  );
  protected readonly days = computed(() =>
    byDay(this.log.data()?.items ?? [], ({ occurredAt }) => occurredAt),
  );

  /** The entry of the sheet; it stays for the exit motion, and when the list is read again. */
  protected readonly shown = signal<AdminLogEntry | null>(null);
  protected readonly sheetOpen = signal(false);

  protected show(entry: AdminLogEntry): void {
    this.shown.set(entry);
    this.sheetOpen.set(true);
  }

  /** The first new entry gets the focus, or “Retry”: “Show more” loses it while it is disabled. */
  protected async more(): Promise<void> {
    const before = this.log.data()?.items.length ?? 0;
    const result = await this.reader.more();
    if (result === 'dropped') return;
    const pressed = this.document.activeElement === this.moreButton()?.nativeElement;
    afterNextRender(
      () => {
        if (!pressed && !isFocusLost(this.document)) return;
        const target =
          result === 'failed'
            ? this.host.querySelector<HTMLElement>('ft-load-problem button')
            : this.host.querySelectorAll<HTMLElement>('.ft-log-row button')[before];
        (target ?? this.moreButton()?.nativeElement)?.focus();
        this.focus.keep();
      },
      { injector: this.injector },
    );
  }

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }
}
