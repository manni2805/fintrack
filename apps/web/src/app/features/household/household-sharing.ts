import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  afterNextRender,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import type { HouseholdDetail, HouseholdSharing } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSwitch } from '@manni2805/pane/switch';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { HouseholdFeedback } from './household-feedback';

const SWITCHES: { key: keyof HouseholdSharing; label: string; hint?: string }[] = [
  { key: 'shareGoals', label: 'household.share.goals' },
  { key: 'shareRates', label: 'household.share.rates' },
  { key: 'shareBalances', label: 'household.share.balances' },
  {
    key: 'shareExemption',
    label: 'household.share.exemption',
    hint: 'household.share.exemptionHint',
  },
];

/**
 * S13 "Sharing" of a shared household for its admins: one `pn-switch` per area (savings goals,
 * savings rates, balances, tax exemption), each in a list row and named by its `label`. A switch
 * applies at once (`PATCH /api/households/:hid`) and emits the household as the server returned
 * it. Offline nothing is sent: a toast says why and the switch flips back (states.md, ADR 0014);
 * a failure flips it back too and says why.
 */
@Component({
  selector: 'ft-household-sharing',
  imports: [PnList, PnListRow, PnSwitch, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pn-list class="ft-sharing" [footer]="t('household.share.footer')" *transloco="let t">
      @for (item of switches; track item.key) {
        <pn-list-row [title]="t(item.label)" [subtitle]="item.hint ? t(item.hint) : undefined">
          <pn-switch
            pnTrailing
            [label]="t(item.label)"
            [checked]="shown()[item.key]"
            [disabled]="busy()"
            (checkedChange)="set(item.key, $event)"
          />
        </pn-list-row>
      }
    </pn-list>
  `,
})
export class HouseholdSharingSettings {
  readonly household = input.required<HouseholdDetail>();
  /** The household after a switch was saved. */
  readonly changed = output<HouseholdDetail>();

  private readonly households = inject(HouseholdsService);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly injector = inject(Injector);
  private readonly online = inject(Connectivity).online;
  protected readonly switches = SWITCHES;
  protected readonly busy = signal(false);
  /** What the switches show: the household, or a change on its way to the server. */
  protected readonly shown = linkedSignal(() => this.sharingOf(this.household()));

  protected async set(key: keyof HouseholdSharing, value: boolean): Promise<void> {
    const before = this.sharingOf(this.household());
    this.shown.set({ ...before, [key]: value });
    if (!this.online()) {
      this.feedback.offline();
      return this.flipBack(before);
    }
    this.busy.set(true);
    try {
      const detail = await this.households.update(this.household().id, { [key]: value });
      this.shown.set(this.sharingOf(detail));
      this.changed.emit(detail);
    } catch (error) {
      this.flipBack(before);
      await this.feedback.failed(error);
    } finally {
      this.busy.set(false);
    }
  }

  /** After the switch was drawn in its new state, so that it moves back visibly. */
  private flipBack(sharing: HouseholdSharing): void {
    afterNextRender(() => this.shown.set(sharing), { injector: this.injector });
  }

  private sharingOf(detail: HouseholdSharing): HouseholdSharing {
    const { shareGoals, shareRates, shareBalances, shareExemption } = detail;
    return { shareGoals, shareRates, shareBalances, shareExemption };
  }
}
