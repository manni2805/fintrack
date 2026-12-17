import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import type { RateInfo } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBadge } from '@manni2805/pane/badge';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { FormatService } from '../../core/format/format.service';

/**
 * The savings rates of a goal (S03) as a `pn-list`, one row each, in the given order. With `editable`
 * an active one opens (`open`); an ended one cannot be changed.
 */
@Component({
  selector: 'ft-rate-rows',
  imports: [NgTemplateOutlet, PnBadge, PnList, PnListRow, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pn-list [footer]="rates().length ? undefined : t('rate.none')" *transloco="let t">
      @for (rate of rates(); track rate.id) {
        <ng-template #lines>
          @if (dates(rate); as text) {
            <span class="ft-line">{{ text }}</span>&ngsp;
          }
          <span class="ft-line">{{
            t('rate.booked', {
              amount: format.money(rate.bookedCents),
              n: rate.executedCount,
            })
          }}</span>
        </ng-template>
        @if (rate.status === 'ended') {
          <pn-list-row [title]="format.rate(rate)">
            <span pnSubtitle><ng-container [ngTemplateOutlet]="lines" /></span>
            <pn-badge pnValue tone="neutral">{{ t('rate.ended') }}</pn-badge>
          </pn-list-row>
        } @else if (editable()) {
          <pn-list-row chevron [title]="format.rate(rate)" (click)="open.emit(rate)">
            <span pnSubtitle><ng-container [ngTemplateOutlet]="lines" /></span>
          </pn-list-row>
        } @else {
          <pn-list-row [title]="format.rate(rate)">
            <span pnSubtitle><ng-container [ngTemplateOutlet]="lines" /></span>
          </pn-list-row>
        }
      }
    </pn-list>
  `,
})
export class RateRows {
  readonly rates = input.required<readonly RateInfo[]>();
  /** The goal of the rates is reached. */
  readonly goalReached = input(false);
  readonly editable = input(false);
  readonly open = output<RateInfo>();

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
