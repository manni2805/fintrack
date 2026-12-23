import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DEFAULT_TIME_ZONE, type HouseholdDetail } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnSearchField } from '@manni2805/pane/search-field';
import { PnSelect } from '@manni2805/pane/select';
import { PN_SHEET_DATA, PnSheetOffline, PnSheetRef } from '@manni2805/pane/sheet';
import { ChoiceList, type ChoiceOption } from '../../building-blocks/choice-list/choice-list';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { type Message, fieldMessages } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import {
  TIME_ZONE_REGIONS,
  type TimeZoneOption,
  type TimeZoneRegion,
  TimeZones,
  findTimeZones,
  regionOf,
} from '../../core/time-zone/time-zones';
import { HouseholdFeedback, isGone, sheetError } from './household-feedback';

export interface TimeZoneSheetData {
  household: Pick<HouseholdDetail, 'id' | 'timeZone'>;
}

/** More results than this are not drawn: nobody reads them, and every letter would draw them again. */
const MAX_FOUND = 50;

interface Group {
  label: string;
  options: ChoiceOption<string>[];
}

let nextId = 0;

/**
 * B39 · Time zone of a household: a search over the several hundred places a browser knows, or one
 * region at a time, each place with its distance from UTC today. Above the region stand the time zone
 * the household has and the one of the device. Nothing changes until “Save time zone”, because the
 * choice decides when savings rates are booked (ADR 0032).
 */
@Component({
  selector: 'ft-time-zone-sheet',
  imports: [
    ChoiceList,
    PnBanner,
    PnButton,
    PnEmptyState,
    PnSearchField,
    PnSelect,
    PnSheetOffline,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="ft-form" novalidate (submit)="save($event)" *transloco="let t">
      <p class="t-body">{{ t('timeZone.explanation') }}</p>
      <pn-search-field
        autocomplete="off"
        name="time-zone-search"
        [placeholder]="t('timeZone.search')"
        [aria-label]="t('timeZone.search')"
        [(value)]="query"
        (keydown.enter)="$event.preventDefault()"
      />
      <!-- Enter in the search must not save. The status is there before its text comes, or a screen
           reader does not say it. -->
      <p class="ft-visually-hidden" role="status">
        @if (searching()) {
          {{ t('timeZone.found', { n: found().length }) }}
        }
      </p>
      @if (!searching()) {
        <ft-choice-list
          [label]="t('timeZone.suggestions')"
          [options]="suggestions()"
          [value]="chosen()"
          (valueChange)="choose($event)"
        />
        <pn-select
          name="region"
          [label]="t('timeZone.region')"
          [options]="regions()"
          [(value)]="region"
        />
      }
      @for (group of groups(); track group.label) {
        <ft-choice-list
          [label]="group.label"
          [options]="group.options"
          [value]="chosen()"
          (valueChange)="choose($event)"
        />
      } @empty {
        <pn-empty-state icon="search" [title]="t('timeZone.none.title')">
          {{ t('timeZone.none.body') }}
        </pn-empty-state>
      }
      @if (searching() && found().length > maxFound) {
        <p class="ft-section-hint t-footnote">{{ t('timeZone.first', { n: maxFound }) }}</p>
      }
      <div class="pn-sheet-actions">
        @if (!online()) {
          <p pnSheetOffline [id]="offlineId">{{ t('offline.sheetHint') }}</p>
        }
        @if (formError(); as error) {
          <pn-banner tone="danger" [title]="t('error.notSaved.title')">
            {{ t(error.key, error.params) }}
          </pn-banner>
        }
        <button
          pnButton
          type="submit"
          variant="filled"
          size="lg"
          block
          [loading]="showBusy()"
          [disabled]="busy() || !online() || !changed()"
          [attr.aria-describedby]="online() ? null : offlineId"
        >
          {{ t('timeZone.save') }}
        </button>
      </div>
    </form>
  `,
})
export class TimeZoneSheet {
  private readonly household = (inject(PN_SHEET_DATA) as TimeZoneSheetData).household;
  private readonly ref = inject(PnSheetRef<HouseholdDetail>);
  private readonly households = inject(HouseholdsService);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly zones = inject(TimeZones);
  /** One moment for all: the distances from UTC do not change while the sheet is open. */
  private readonly now = inject(CLOCK)();
  protected readonly online = inject(Connectivity).online;
  protected readonly offlineId = `ft-time-zone-offline-${++nextId}`;
  protected readonly maxFound = MAX_FOUND;

  protected readonly chosen = signal(this.household.timeZone);
  protected readonly changed = computed(() => this.chosen() !== this.household.timeZone);
  protected readonly query = signal('');
  protected readonly searching = computed(() => this.query().trim() !== '');
  protected readonly region = signal<string | undefined>(regionOf(this.household.timeZone));

  private readonly all = computed(() =>
    this.zones.options(this.now, [this.household.timeZone, this.zones.device()]),
  );
  private readonly regionName = (region: TimeZoneRegion): string => this.zones.region(region);
  protected readonly regions = computed(() =>
    TIME_ZONE_REGIONS.map((region) => ({ value: region, label: this.regionName(region) })),
  );
  protected readonly suggestions = computed(() =>
    [...new Set([this.household.timeZone, this.zones.device(), DEFAULT_TIME_ZONE])]
      .map((name) => this.all().find((option) => option.name === name))
      .filter((option) => option !== undefined)
      .map(asChoice),
  );
  protected readonly found = computed(() =>
    this.searching() ? findTimeZones(this.all(), this.query(), this.regionName) : [],
  );
  /** The places to choose from, by region: those found, or the ones of the region. */
  protected readonly groups = computed<Group[]>(() => {
    const shown = this.searching()
      ? this.found().slice(0, MAX_FOUND)
      : this.all().filter(({ region }) => region === this.region());
    return TIME_ZONE_REGIONS.map((region) => ({
      label: this.regionName(region),
      options: shown.filter((option) => option.region === region).map(asChoice),
    })).filter(({ options }) => options.length > 0);
  });

  protected readonly formError = signal<Message | null>(null);
  protected readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);

  constructor() {
    const subscription = inject(SessionService).ended.subscribe(() => this.ref.close());
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  protected choose(name: string): void {
    this.formError.set(null);
    this.chosen.set(name);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online() || !this.changed()) return;
    this.formError.set(null);
    this.busy.set(true);
    try {
      const detail = await this.households.update(this.household.id, { timeZone: this.chosen() });
      this.feedback.done('timeZone.saved');
      this.ref.close(detail);
    } catch (error) {
      if (isGone(error)) {
        await this.feedback.gone();
        this.ref.close();
        return;
      }
      this.formError.set(fieldMessages(error)['timeZone'] ?? sheetError(error));
    } finally {
      this.busy.set(false);
    }
  }
}

const asChoice = ({ name, city, offset }: TimeZoneOption): ChoiceOption<string> => ({
  value: name,
  label: city,
  text: offset,
});
