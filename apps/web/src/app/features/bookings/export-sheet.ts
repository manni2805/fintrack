import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { EXPORT_MAX_BOOKINGS, ErrorCode, type ExportFormat } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnFieldGroup } from '@manni2805/pane/field-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSegmented } from '@manni2805/pane/segmented';
import { PN_SHEET_DATA, PnSheetOffline, PnSheetRef } from '@manni2805/pane/sheet';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { SessionOverError, hasErrorCode } from '../../core/api/api-error';
import type { Message } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { type BookingFilter, BookingsService } from '../../core/bookings/bookings.service';
import { FormatService } from '../../core/format/format.service';
import { Connectivity } from '../../core/network/connectivity';
import { LanguageService } from '../../i18n/language.service';
import { sheetError } from '../household/household-feedback';
import { FileDelivery } from './file-delivery';

/** What the page hands to B11: its filter and how to name it. */
export interface ExportSheetData {
  householdId: string;
  filter: BookingFilter;
  /** Names by id, for the accounts, goals and savings rates in the filter (S08). */
  accountNames?: ReadonlyMap<string, string>;
  goalNames?: ReadonlyMap<string, string>;
  rateNames?: ReadonlyMap<string, string>;
  /** S04: the goal of the page, and the cycle it shows (`null` for all of them). */
  goal?: { name: string; cycle: number | null };
}

/** A line of the summary: a label and its value. */
interface SummaryRow {
  label: string;
  value: string;
}

const MEDIA_TYPES: Record<ExportFormat, string> = { csv: 'text/csv', pdf: 'application/pdf' };

let nextId = 0;

/**
 * B11 · Export transactions, opened with `PnSheet.open()` from the export icon of S08 and S04. It
 * says what goes into the file – the filters of the page, which cannot be changed here – and how many
 * bookings that are, then fetches the file in the chosen format and the app's language and hands it
 * over (`FileDelivery`). Closes with `true` once the file is handed over; problems stay in the sheet.
 */
@Component({
  selector: 'ft-export-sheet',
  imports: [
    PnBanner,
    PnButton,
    PnFieldGroup,
    PnList,
    PnListRow,
    PnSegmented,
    PnSheetOffline,
    PnSkeleton,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="ft-form" novalidate (submit)="download($event)" *transloco="let t">
      <pn-list>
        @for (row of summary(); track row.label) {
          <pn-list-row [title]="row.label">
            <span pnValue class="ft-long-name">{{ row.value }}</span>
          </pn-list-row>
        }
      </pn-list>
      <div [attr.aria-busy]="counting() || null">
        <p class="t-body" role="status">
          {{ count() === null ? '' : t('export.count', { n: count() }) }}
        </p>
        @if (skeleton()) {
          <pn-skeleton variant="text" width="60%" />
        }
      </div>
      <pn-field-group [label]="t('export.format')">
        <pn-segmented
          [label]="t('export.format')"
          [options]="[
            { value: 'csv', label: t('export.csv') },
            { value: 'pdf', label: t('export.pdf') },
          ]"
          [value]="format()"
          (valueChange)="format.set($event === 'csv' ? 'csv' : 'pdf')"
        />
      </pn-field-group>
      <div class="pn-sheet-actions">
        @if (!online()) {
          <p pnSheetOffline [id]="offlineId">{{ t('offline.sheetHint') }}</p>
        } @else if (empty()) {
          <pn-banner tone="info" [id]="reasonId">{{ t('export.none') }}</pn-banner>
        } @else if (tooMany()) {
          <pn-banner tone="warning" [id]="reasonId">
            {{ t('errors.code.EXPORT_TOO_LARGE', limitParams()) }}
          </pn-banner>
        }
        @if (error(); as problem) {
          <pn-banner tone="danger">{{ t(problem.key, problem.params) }}</pn-banner>
        }
        <button
          pnButton
          type="submit"
          variant="filled"
          size="lg"
          block
          [loading]="showBusy()"
          [disabled]="busy() || !online() || blocked()"
          [attr.aria-describedby]="!online() ? offlineId : blocked() ? reasonId : null"
        >
          {{ t(shares() ? 'export.share' : 'export.download') }}
        </button>
      </div>
    </form>
  `,
})
export class ExportSheet {
  private readonly data = inject(PN_SHEET_DATA) as ExportSheetData;
  private readonly ref = inject(PnSheetRef<boolean>);
  private readonly bookings = inject(BookingsService);
  private readonly delivery = inject(FileDelivery);
  private readonly language = inject(LanguageService);
  private readonly transloco = inject(TranslocoService);
  private readonly formatter = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  protected readonly offlineId = `ft-export-offline-${++nextId}`;
  protected readonly reasonId = `ft-export-reason-${nextId}`;

  /** PDF first (B11); the choice is not remembered. */
  protected readonly format = signal<ExportFormat>('pdf');
  /** How many bookings the filter finds; `null` until known. */
  protected readonly count = signal<number | null>(null);
  protected readonly counting = signal(false);
  protected readonly skeleton = delayedLoading(this.counting);
  protected readonly tooMany = computed(() => (this.count() ?? 0) > EXPORT_MAX_BOOKINGS);
  /** The filter finds nothing; a number that could not be read does not block. */
  protected readonly empty = computed(() => this.count() === 0);
  /** Nothing is sent: no transaction, or too many. */
  protected readonly blocked = computed(() => this.empty() || this.tooMany());
  protected readonly limitParams = computed(() => ({
    limit: this.formatter.count(EXPORT_MAX_BOOKINGS),
    count: this.formatter.count(this.count() ?? 0),
  }));
  protected readonly shares = computed(() => this.delivery.shares(MEDIA_TYPES[this.format()]));
  protected readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);
  protected readonly error = signal<Message | null>(null);
  private readonly focusError = errorFocus();

  /**
   * Every filter of the page as a row: year and month on S08 (“All” without one), then the accounts,
   * goals and savings rates that are chosen; the goal and the open cycle on S04; the type on both.
   */
  protected readonly summary = computed<SummaryRow[]>(() => {
    this.language.lang();
    const { filter, goal, accountNames, goalNames, rateNames } = this.data;
    const t = (key: string) => this.transloco.translate<string>(key);
    const named = (
      label: string,
      ids: readonly string[] = [],
      names?: ReadonlyMap<string, string>,
    ) =>
      ids.length === 0
        ? []
        : [{ label: t(label), value: ids.map((id) => names?.get(id) ?? '').join(', ') }];
    const all = t('export.all');
    const rows: SummaryRow[] = goal
      ? [
          { label: t('transaction.goal'), value: goal.name },
          ...(goal.cycle === null ? [] : [{ label: t('export.cycle'), value: `${goal.cycle}` }]),
        ]
      : [
          { label: t('filter.year'), value: filter.year?.join(', ') || all },
          {
            label: t('filter.month'),
            value: filter.month?.map((month) => this.formatter.month(month)).join(', ') || all,
          },
          ...named('filter.account', filter.accountId, accountNames),
          ...named('filter.goal', filter.goalId, goalNames),
          ...named('filter.rate', filter.rateId, rateNames),
        ];
    if (filter.type) {
      rows.push({ label: t('transaction.type'), value: t(`transaction.show.${filter.type}`) });
    }
    return rows;
  });

  constructor() {
    // Read once online: offline the export cannot be made anyway.
    effect(() => {
      if (this.online()) untracked(() => void this.readCount());
    });
    const subscription = inject(SessionService).ended.subscribe(() => this.ref.close());
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  private async readCount(): Promise<void> {
    if (this.counting() || this.count() !== null) return;
    this.counting.set(true);
    try {
      this.count.set(await this.bookings.count(this.data.householdId, this.data.filter));
    } catch {
      // Without the number the file can still be made; the API checks the limit itself.
    } finally {
      this.counting.set(false);
    }
  }

  protected async download(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online() || this.blocked()) return;
    this.error.set(null);
    this.busy.set(true);
    try {
      const { householdId, filter } = this.data;
      const file = await this.bookings.exportFile(
        householdId,
        filter,
        this.format(),
        this.language.lang(),
      );
      if ((await this.delivery.deliver(file)) !== 'cancelled') this.ref.close(true);
    } catch (error) {
      if (error instanceof SessionOverError) return;
      this.error.set(this.problem(error));
      this.focusError();
    } finally {
      this.busy.set(false);
    }
  }

  /** The text of a failure; the limit and the count of `EXPORT_TOO_LARGE` as numbers are shown. */
  private problem(error: unknown): Message {
    const message = sheetError(error);
    if (!hasErrorCode(error, ErrorCode.EXPORT_TOO_LARGE)) return message;
    const { limit, count } = message.params;
    return {
      key: message.key,
      params: {
        limit: typeof limit === 'number' ? this.formatter.count(limit) : limit,
        count: typeof count === 'number' ? this.formatter.count(count) : count,
      },
    };
  }
}
