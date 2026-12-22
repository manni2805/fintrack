import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { ADMIN_LOG_GROUPS, type AdminLogEntry, type AdminLogGroup } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { PnI18n } from '@manni2805/pane/core';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSelect } from '@manni2805/pane/select';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { PageFocus, isFocusLost } from '../../building-blocks/page-focus/page-focus';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { AdminService } from '../../core/admin/admin.service';
import { byDay } from '../../core/format/by-day';
import { FormatService } from '../../core/format/format.service';
import { Connectivity } from '../../core/network/connectivity';
import { NotificationBell } from '../notifications/notification-bell';
import { AdminRead } from './admin-read';
import { AdminState } from './admin-state';
import { LogEntrySheet } from './log-entry-sheet';
import { eventOf, personOf } from './log-events';
import { type LogFilter, LogReader } from './log-reader';
import { byName } from './user-list';

/** The option “All”: a select has only texts as values. */
const ALL = 'all';

/**
 * S35 · Log (`/admin/log`): who signed in, what failed and what was changed about accounts and
 * access, newest first and by day (ADR 0030). It can be filtered by event and person; the filters are
 * neither in the address nor stored. A row opens all of the event (B37). Nothing of it is kept on the
 * device.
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
    PnSelect,
    PnSkeleton,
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
      <div class="ft-page" [attr.aria-busy]="busy() || null">
        <ft-admin-state height="320" hintId="ft-log-offline" [read]="log" (back)="go('/admin')">
          @if (log.data(); as data) {
            <div class="ft-log-filters">
              <pn-select
                name="log-event"
                [label]="t('admin.log.filter.event')"
                [options]="groups()"
                [disabled]="!online()"
                [value]="reader.filter().group ?? all"
                (valueChange)="filterBy({ group: groupOf($event) })"
              />
              <pn-select
                name="log-person"
                [label]="t('admin.log.filter.person')"
                [options]="people()"
                [disabled]="!online()"
                [value]="reader.filter().userId ?? all"
                (valueChange)="filterBy({ userId: $event === all ? null : ($event ?? null) })"
              />
            </div>
            <!-- There before the text comes, or a screen reader does not say it. -->
            <p class="ft-visually-hidden" role="status">{{ announced() }}</p>
            @if (skeleton()) {
              <pn-skeleton variant="block" height="240" />
            } @else if (reader.missing()) {
              <!-- Online the error stands at the top. -->
              @if (offlineError(); as error) {
                <ft-load-problem noBack offlineText="admin.offline" [error]="error" />
              }
            } @else {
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
                  [disabled]="!online() || busy()"
                  [attr.aria-describedby]="online() ? null : 'ft-log-offline'"
                  (click)="more()"
                >
                  {{ t('admin.log.more') }}
                </button>
              }
              <p class="t-footnote ft-muted ft-log-note ft-list-inset">{{ t('admin.log.note') }}</p>
            }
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
  private readonly admin = inject(AdminService);
  private readonly router = inject(Router);
  private readonly transloco = inject(TranslocoService);
  private readonly i18n = inject(PnI18n);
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
  protected readonly all = ALL;
  /** Waiting for the entries of another filter. */
  protected readonly busy = computed(() => this.reader.outdated() && this.log.error() === null);
  protected readonly skeleton = delayedLoading(this.busy);
  protected readonly offlineError = computed(() => (this.online() ? null : this.log.error()));
  /** How many entries a new filter has brought, for screen readers. */
  protected readonly announced = signal('');

  protected readonly groups = computed(() => [
    { value: ALL, label: this.text('filter.all') },
    ...ADMIN_LOG_GROUPS.map((group) => ({ value: group, label: this.text(`filter.${group}`) })),
  ]);
  /** For the filter “Person”. The log works without it, so a failure is not shown. */
  private readonly users = new AdminRead(() => this.admin.users());
  protected readonly people = computed(() => {
    const users = [...(this.users.data() ?? [])].sort(byName(this.i18n.locale()));
    const times = new Map<string, number>();
    for (const { name } of users) times.set(name, (times.get(name) ?? 0) + 1);
    return [
      { value: ALL, label: this.text('filter.all') },
      ...users.map(({ id, name, email }) => ({
        value: id,
        label: times.get(name) === 1 ? name : `${name} (${email})`,
      })),
    ];
  });

  protected readonly days = computed(() =>
    byDay(this.log.data()?.items ?? [], ({ occurredAt }) => occurredAt),
  );

  /** The entry of the sheet; it stays for the exit motion, and when the list is read again. */
  protected readonly shown = signal<AdminLogEntry | null>(null);
  protected readonly sheetOpen = signal(false);

  constructor() {
    // Without the role nothing of an entry stays, and nothing opens again with it.
    effect(() => {
      if (this.log.allowed()) return;
      this.shown.set(null);
      this.sheetOpen.set(false);
    });
    // The chosen person has been deleted: the select could not show them any more.
    effect(() => {
      const users = this.users.data();
      const chosen = untracked(this.reader.filter).userId;
      if (!users || chosen === null || users.some(({ id }) => id === chosen)) return;
      untracked(() => void this.filterBy({ userId: null }));
    });
  }

  protected groupOf(value: string | undefined): AdminLogGroup | null {
    return ADMIN_LOG_GROUPS.find((group) => group === value) ?? null;
  }

  protected async filterBy(change: Partial<LogFilter>): Promise<void> {
    // Empty first, so that the same number is said again.
    this.announced.set('');
    if (!(await this.reader.filterBy(change))) return;
    const n = this.log.data()?.items.length ?? 0;
    this.announced.set(this.transloco.translate('admin.log.shown', { n }));
  }

  /** Follows the language, as it reads Pane's signal of it. */
  private text(key: string): string {
    return this.transloco.translate(`admin.log.${key}`, {}, this.i18n.lang());
  }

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
