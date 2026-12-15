import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';

let nextId = 0;

/**
 * The collapsible filter bar of S08 (and S04, which uses S08's filters): layout only. The page
 * projects the Pane filter controls and owns their values; the bar arranges them and hides the
 * secondary ones behind a "Filters · n" button (`tinted`) on narrow screens.
 *
 * - The main filter (year, `pn-multi-select`) carries the attribute `ftFilterMain` and is always
 *   visible; every other projected control (month, account, savings goal, savings rate) goes into
 *   the collapsible part.
 * - Below 840 px: year and "Filters · n" in one row, the other filters below it as a 2 × 2 grid
 *   while expanded. From 840 px all filters are open, three per row, and the button is gone; from
 *   1200 px they share one row. Media queries in `styles.css`, the breakpoints of Pane's app shell.
 * - The button is a disclosure: `aria-expanded` and `aria-controls` point at the collapsible part.
 *   `count` is the number of active filters behind it; `expanded` is a model, so the page can keep
 *   the state.
 *
 * ```html
 * <ft-filter-bar [count]="activeFilters()" [(expanded)]="filtersOpen">
 *   <pn-multi-select ftFilterMain [label]="t('…year')" [options]="years()" [(value)]="year" />
 *   <pn-multi-select [label]="t('…month')" [options]="months()" [(value)]="month" />
 *   …
 * </ft-filter-bar>
 * ```
 */
@Component({
  selector: 'ft-filter-bar',
  imports: [PnButton, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ft-filter-bar' },
  template: `
    <div class="ft-filter-bar-main"><ng-content select="[ftFilterMain]" /></div>
    <div class="ft-filter-bar-toggle" *transloco="let t">
      <button
        pnButton
        variant="tinted"
        type="button"
        [attr.aria-expanded]="expanded()"
        [attr.aria-controls]="panelId"
        [attr.aria-label]="t('filter.toggleLabel', { count: count() })"
        (click)="expanded.set(!expanded())"
      >
        {{ t('filter.toggle', { count: count() }) }}
      </button>
    </div>
    <div class="ft-filter-bar-more" [id]="panelId" [class.ft-filter-bar-collapsed]="!expanded()">
      <ng-content />
    </div>
  `,
})
export class FilterBar {
  /** Number of active filters behind the button ("Filters · 2"); 0 shows "Filters". */
  readonly count = input(0);
  /** Whether the other filters are shown below 840 px; from 840 px they always are. */
  readonly expanded = model(false);

  protected readonly panelId = `ft-filter-bar-${++nextId}`;
}
