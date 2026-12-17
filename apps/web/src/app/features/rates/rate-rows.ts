import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import type { RateInfo } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBadge } from '@manni2805/pane/badge';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { FormatService } from '../../core/format/format.service';

/** The savings rates of a goal (S03) as a `pn-list`, one row each, in the given order. */
@Component({
  selector: 'ft-rate-rows',
  imports: [PnBadge, PnList, PnListRow, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pn-list [footer]="rates().length ? undefined : t('rate.none')" *transloco="let t">
      @for (rate of rates(); track rate.id) {
        <pn-list-row [title]="format.rate(rate)">
          <span pnSubtitle>
            @if (dates(rate); as text) {
              <span class="ft-line">{{ text }}</span>&ngsp;
            }
            <span class="ft-line">{{
              t('rate.booked', {
                amount: format.money(rate.bookedCents),
                n: rate.executedCount,
              })
            }}</span>
          </span>
          @if (rate.status === 'ended') {
            <pn-badge pnValue tone="neutral">{{ t('rate.ended') }}</pn-badge>
          }
        </pn-list-row>
      }
    </pn-list>
  `,
})
export class RateRows {
  readonly rates = input.required<readonly RateInfo[]>();
  /** The goal of the rates is reached. */
  readonly goalReached = input(false);

  private readonly transloco = inject(TranslocoService);
  protected readonly format = inject(FormatService);

  /**
   * “Next: 28 Dec · Until the goal”; short dates, so that it fits one line on a phone. Once the goal
   * is reached, the API ends such a rate at its next date without a deposit, so none is announced.
   */
  protected dates({ status, nextDate, endRule }: RateInfo): string | undefined {
    const t = (key: string, params = {}) => this.transloco.translate<string>(`rate.${key}`, params);
    if (status === 'active' && endRule.type === 'goal' && this.goalReached()) {
      return t('endsReached');
    }
    if (nextDate === null) return undefined;
    const next = t('next', { date: this.format.date(nextDate, 'short') });
    if (endRule.type === 'never') return next;
    const end = t(`until.${endRule.type}`, {
      ...(endRule.type === 'date' && { date: this.format.date(endRule.date, 'short') }),
      ...(endRule.type === 'count' && { n: endRule.count }),
    });
    return `${next} · ${end}`;
  }
}
