import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import type { HouseholdDetail } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PN_SHEET_DATA, PnSheetOffline } from '@manni2805/pane/sheet';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnSwitch } from '@manni2805/pane/switch';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { ApiError, SessionOverError, toApiError } from '../../core/api/api-error';
import type { Message } from '../../core/api/error-message';
import { ExemptionSharesService } from '../../core/exemption/exemption-shares.service';
import { ExemptionService } from '../../core/exemption/exemption.service';
import { Connectivity } from '../../core/network/connectivity';
import { isGone, sheetError } from '../household/household-feedback';
import { SheetOutcome } from './sheet-outcome';

export interface SharesSheetData {
  /** The private household. */
  householdId: string;
  holderId: string;
  /** “Alex”, or “Alex & Sam”. */
  name: string;
}

/**
 * B33 · Show in households: a switch per shared household of the user, saved at once.
 *
 * The changes of one household are sent one after the other, so that quick taps end with what the user
 * sees last. What the API has is not known after a lost answer: the shares are read again then, and a
 * newer wish is sent in any case. A change that is on its way when the sheet closes is still finished.
 */
@Component({
  selector: 'ft-shares-sheet',
  imports: [
    LoadProblem,
    PnBanner,
    PnList,
    PnListRow,
    PnSheetOffline,
    PnSkeleton,
    PnSwitch,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ft-form" *transloco="let t">
      <p class="t-body ft-long-name">{{ t('exemption.shares.about', { name: data.name }) }}</p>
      @if (households(); as list) {
        @if (list.length > 0) {
          <pn-list [footer]="t('exemption.shares.hint')">
            @for (household of list; track household.id) {
              @let state = household.shareExemption ? 'switchedOn' : 'switchedOff';
              <pn-list-row [subtitle]="t('exemption.shares.' + state)">
                <span pnTitle class="ft-long-name">{{ household.name }}</span>
                <pn-switch
                  pnTrailing
                  [label]="household.name ?? ''"
                  [checked]="shown().has(household.id)"
                  [disabled]="!online()"
                  (checkedChange)="set(household.id, $event)"
                />
              </pn-list-row>
            }
          </pn-list>
        } @else {
          <p class="t-body ft-muted">{{ t('exemption.shares.none') }}</p>
        }
      } @else if (loadError(); as error) {
        <ft-load-problem noBack [error]="error" (retry)="load()" />
      } @else {
        <div [attr.aria-busy]="true">
          @if (skeleton()) {
            <pn-skeleton variant="block" height="120" />
          }
        </div>
      }
      @if (!online() || saveError()) {
        <div class="pn-sheet-actions">
          @if (!online()) {
            <p pnSheetOffline>{{ t('offline.sheetHint') }}</p>
          }
          @if (saveError(); as failure) {
            <pn-banner tone="danger" [title]="t('error.notSaved.title')">
              {{ t(failure.key, failure.params) }}
            </pn-banner>
          }
        </div>
      }
    </div>
  `,
})
export class SharesSheet {
  protected readonly data = inject(PN_SHEET_DATA) as SharesSheetData;
  private readonly exemption = inject(ExemptionService);
  private readonly shares = inject(ExemptionSharesService);
  protected readonly online = inject(Connectivity).online;
  private readonly outcome = new SheetOutcome<void>(this.data.householdId, () =>
    this.exemption.refresh(),
  );

  /** The shared households of the user; `null` until they and the shares are known. */
  protected readonly households = signal<HouseholdDetail[] | null>(null);
  protected readonly loadError = signal<ApiError | null>(null);
  protected readonly saveError = signal<Message | null>(null);
  protected readonly skeleton = delayedLoading(
    computed(() => this.households() === null && this.loadError() === null),
  );
  /** The households whose switch is on. */
  protected readonly shown = signal<ReadonlySet<string>>(new Set());
  /** What the API had for a household when it was last known. */
  private readonly stored = new Map<string, boolean>();
  /** The households with a lost answer: what the API has may differ from `stored`. */
  private readonly unsure = new Set<string>();
  /** The households with a change on its way. */
  private readonly saving = new Set<string>();

  constructor() {
    void this.load();
  }

  protected async load(): Promise<void> {
    this.loadError.set(null);
    try {
      const [shared, households] = await Promise.all([
        this.shares.list(this.data.holderId),
        this.shares.targets(),
      ]);
      this.take(shared, households);
      this.households.set(households);
    } catch (thrown) {
      const error = toApiError(thrown);
      if (error instanceof SessionOverError) return;
      // Only the holder can be missing: a household that is gone is left out.
      if (isGone(error)) this.outcome.gone('exemption.shares.gone');
      else this.loadError.set(error);
    }
  }

  /** Shows what the API has, but for the switches that are being saved. */
  private take(shared: readonly string[], households: readonly HouseholdDetail[]): void {
    for (const { id } of households) {
      if (this.saving.has(id)) continue;
      this.know(id, shared.includes(id));
      this.show(id, shared.includes(id));
    }
  }

  private know(id: string, on: boolean): void {
    this.stored.set(id, on);
    this.unsure.delete(id);
  }

  /** Whether the API has what the switch shows. */
  private settled(id: string): boolean {
    return !this.unsure.has(id) && this.stored.get(id) === this.shown().has(id);
  }

  private show(id: string, on: boolean): void {
    this.shown.update(
      (shown) => new Set([...shown].filter((one) => one !== id).concat(on ? id : [])),
    );
  }

  protected set(id: string, on: boolean): void {
    this.show(id, on);
    this.saveError.set(null);
    if (!this.saving.has(id)) void this.save(id);
  }

  /** Sends what the switch shows until the API has it, or has refused it. */
  private async save(id: string): Promise<void> {
    this.saving.add(id);
    let refused: unknown = null;
    while (refused === null && !this.settled(id)) {
      const on = this.shown().has(id);
      try {
        await this.shares.set(this.data.holderId, id, on);
        this.know(id, on);
      } catch (error) {
        await this.lookUp(id, on, error);
        // A newer wish, or the change was stored after all: nothing to say.
        if (this.shown().has(id) === on && !this.settled(id)) refused = error;
      }
    }
    this.saving.delete(id);
    if (refused === null) return;
    this.show(id, this.stored.get(id) ?? false);
    if (refused instanceof SessionOverError || !this.outcome.failed(refused)) return;
    this.saveError.set(
      isGone(refused) ? { key: 'household.gone', params: {} } : sheetError(refused),
    );
    if (isGone(refused)) await this.load();
  }

  /** After a lost answer the change may be stored: the shares say so, if they can be read. */
  private async lookUp(id: string, on: boolean, error: unknown): Promise<void> {
    if (error instanceof SessionOverError) return;
    const { status } = toApiError(error);
    if (status !== 0 && status < 500) return;
    this.unsure.add(id);
    if (this.shown().has(id) !== on) return;
    try {
      this.know(id, (await this.shares.list(this.data.holderId)).includes(id));
    } catch {
      // Still unsure: the next tap is sent whatever it says.
    }
  }
}
