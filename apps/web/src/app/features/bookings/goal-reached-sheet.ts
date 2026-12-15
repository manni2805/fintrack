import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import type { GoalInfo } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnAmount } from '@manni2805/pane/amount';
import { PnButton } from '@manni2805/pane/button';
import { PnIcon } from '@manni2805/pane/icon';
import { PN_SHEET_DATA, PnSheetOffline, PnSheetRef } from '@manni2805/pane/sheet';
import { SessionService } from '../../core/auth/session.service';
import { FormatService } from '../../core/format/format.service';
import { Connectivity } from '../../core/network/connectivity';

let nextId = 0;

/**
 * B08 · Goal reached: congratulates after a deposit that reached the goal (`PN_SHEET_DATA`) and
 * closes with `payOut` when the user wants to pay it out now.
 */
@Component({
  selector: 'ft-goal-reached-sheet',
  imports: [PnAmount, PnButton, PnIcon, PnSheetOffline, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ft-stack' },
  template: `
    <ng-container *transloco="let t">
      <div class="ft-goal-reached">
        <span class="ft-goal-icon"><pn-icon name="trophy" [size]="24" /></span>
        <p class="t-headline ft-long-name">{{ goal.name }}</p>
        <p class="t-numeral"><pn-amount [value]="format.money(goal.savedCents)" /></p>
        <p>{{ t('goal.reachedText') }}</p>
        @if (goal.repeatRule.type !== 'none') {
          <p class="t-footnote">{{ t('goal.restartsHint', { zero: format.money(0) }) }}</p>
        }
      </div>
      <div class="pn-sheet-actions">
        @if (!online()) {
          <p pnSheetOffline [id]="offlineId">{{ t('offline.sheetHint') }}</p>
        }
        <button
          pnButton
          type="button"
          variant="filled"
          size="lg"
          block
          [disabled]="!online()"
          [attr.aria-describedby]="online() ? null : offlineId"
          (click)="ref.close('payOut')"
        >
          {{ t('goal.payOutNow') }}
        </button>
        <button pnButton type="button" variant="plain" size="lg" block (click)="ref.close()">
          {{ t('goal.payOutLater') }}
        </button>
      </div>
    </ng-container>
  `,
})
export class GoalReachedSheet {
  protected readonly goal = inject(PN_SHEET_DATA) as GoalInfo;
  protected readonly ref = inject<PnSheetRef<'payOut'>>(PnSheetRef);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  protected readonly offlineId = `ft-goal-reached-offline-${++nextId}`;

  constructor() {
    const subscription = inject(SessionService).ended.subscribe(() => this.ref.close());
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }
}
