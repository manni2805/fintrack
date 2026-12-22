import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DEFAULT_PAGE_VIEWS, HOME_SECTIONS, type HomeSection } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PN_SHEET_DATA, PnSheetOffline } from '@manni2805/pane/sheet';
import { PnSwitch } from '@manni2805/pane/switch';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { SessionOverError, toApiError } from '../../core/api/api-error';
import type { Message } from '../../core/api/error-message';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { OverviewService, type SectionsUpdate } from '../../core/overview/overview.service';
import { SheetOutcome } from '../exemption/sheet-outcome';
import { HouseholdFeedback, isGone, sheetError } from '../household/household-feedback';

export interface ViewSheetData {
  householdId: string;
  householdName: string;
  /** The sections the household shares with the user, in the order of the page. */
  offered: readonly HomeSection[];
  /** The sections that are switched on, as the overview says. */
  visible: readonly HomeSection[];
}

/** What each section is called on the page. */
const TITLES: Readonly<Record<HomeSection, string>> = {
  keyFigures: 'overview.keyFigures',
  goalsDue: 'overview.goalsDue',
  recentBookings: 'account.recent',
  depositsPerMonth: 'overview.depositsPerMonth',
  savedOverTime: 'overview.savedOverTime',
  ratesPerMonth: 'overview.ratesPerMonth',
};
const DEFAULTS = HOME_SECTIONS.filter((section) => DEFAULT_PAGE_VIEWS.home[section]);

let nextId = 0;

/**
 * B23 · View: which sections of the overview the user sees in one household. “Done” saves what was
 * changed, reads the overview again and then closes with `true`, so the page shows the new sections
 * when the sheet is gone. “Reset” only shows the defaults; they too are saved with “Done”.
 *
 * Only the changes are sent, so what another device changed meanwhile stays. After a lost answer the
 * API may have them already: those sections are sent again even if the user changed them back.
 */
@Component({
  selector: 'ft-view-sheet',
  imports: [PnBanner, PnButton, PnList, PnListRow, PnSheetOffline, PnSwitch, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="ft-form" novalidate (submit)="save($event)" *transloco="let t">
      <p class="t-body ft-long-name">
        {{ t('overview.view.about', { name: data.householdName }) }}
      </p>
      <pn-list>
        @for (section of data.offered; track section) {
          @let title = t(titles[section]);
          <pn-list-row [subtitle]="t('overview.view.' + section)">
            <span pnTitle class="ft-view-section">{{ title }}</span>
            <pn-switch
              pnTrailing
              [label]="title"
              [checked]="chosen().has(section)"
              [disabled]="busy()"
              (checkedChange)="set(section, $event)"
            />
          </pn-list-row>
        }
      </pn-list>
      <div class="pn-sheet-actions">
        @if (!online()) {
          <p pnSheetOffline [id]="offlineId">{{ t('offline.sheetHint') }}</p>
        }
        @if (error(); as failure) {
          <pn-banner tone="danger" [title]="t('error.notSaved.title')">
            {{ t(failure.key, failure.params) }}
          </pn-banner>
        }
        <button
          pnButton
          type="submit"
          variant="filled"
          size="lg"
          block
          [loading]="showBusy()"
          [disabled]="busy() || !online()"
          [attr.aria-describedby]="online() ? null : offlineId"
        >
          {{ t('common.done') }}
        </button>
        <button
          pnButton
          type="button"
          variant="tinted"
          size="lg"
          block
          [disabled]="busy()"
          (click)="reset()"
        >
          {{ t('common.reset') }}
        </button>
      </div>
    </form>
  `,
})
export class ViewSheet {
  protected readonly data = inject(PN_SHEET_DATA) as ViewSheetData;
  private readonly overview = inject(OverviewService);
  private readonly households = inject(HouseholdsService);
  private readonly feedback = inject(HouseholdFeedback);
  protected readonly online = inject(Connectivity).online;
  protected readonly titles = TITLES;
  protected readonly offlineId = `ft-view-offline-${++nextId}`;

  protected readonly chosen = signal<ReadonlySet<HomeSection>>(new Set(this.data.visible));
  protected readonly error = signal<Message | null>(null);
  protected readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);
  /** The user started from the defaults again. */
  private wasReset = false;
  /** Sent, but the answer got lost: the API may have them. */
  private readonly unsure = new Set<HomeSection>();
  private readonly focusError = errorFocus();
  private readonly outcome = new SheetOutcome<true | undefined>(this.data.householdId, () =>
    this.showSections(),
  );

  protected set(section: HomeSection, on: boolean): void {
    const chosen = new Set(this.chosen());
    if (on) chosen.add(section);
    else chosen.delete(section);
    this.chosen.set(chosen);
  }

  protected reset(): void {
    this.wasReset = true;
    this.chosen.set(new Set(DEFAULTS));
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online()) return;
    const changes = this.changes();
    if (changes !== null && Object.keys(changes).length === 0) {
      return this.outcome.close(undefined);
    }
    this.error.set(null);
    this.busy.set(true);
    try {
      await this.overview.saveSections(this.data.householdId, changes);
      await this.showSections();
      this.outcome.close(true);
    } catch (error) {
      this.failed(error, changes);
    } finally {
      this.busy.set(false);
    }
  }

  /** What to send: `null` for the defaults after “Reset”, else the sections that may differ. */
  private changes(): SectionsUpdate {
    const chosen = this.chosen();
    const isChosen = (section: HomeSection) => chosen.has(section);
    if (this.wasReset && HOME_SECTIONS.every((s) => isChosen(s) === DEFAULTS.includes(s))) {
      return null;
    }
    const differs = (section: HomeSection) =>
      this.wasReset ||
      this.unsure.has(section) ||
      isChosen(section) !== this.data.visible.includes(section);
    return Object.fromEntries(
      HOME_SECTIONS.filter(differs).map((section) => [section, isChosen(section)]),
    );
  }

  /** Reads the overview again, unless the page is about another household by now. */
  private async showSections(): Promise<void> {
    if (this.households.activeId() === this.data.householdId) await this.overview.load();
  }

  private failed(error: unknown, changes: SectionsUpdate): void {
    if (error instanceof SessionOverError) return;
    if (isGone(error)) {
      void this.feedback.gone();
      return this.outcome.close(undefined);
    }
    const { status } = toApiError(error);
    if (status === 0 || status >= 500) {
      const sent = changes ?? DEFAULT_PAGE_VIEWS.home;
      for (const section of HOME_SECTIONS) if (section in sent) this.unsure.add(section);
    }
    if (!this.outcome.failed(error)) return;
    this.error.set(sheetError(error));
    this.focusError();
  }
}
