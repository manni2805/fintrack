import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane';

/** Heading levels a section can have; level 1 is the page title in `pn-nav-bar`. */
export type SectionLevel = 2 | 3 | 4 | 5 | 6;

/**
 * The header of a section on a page (S01, S03, S07, S09, S10, S13): a title and, on the right,
 * at most one action – "Show all" (`plain sm`) or "Add …" (`tinted sm`, Pane `Button`: an action
 * for a section is never `filled`). FinTrack-own until Pane has a section header (Pane candidate).
 *
 * "Show all" gets a unique screen-reader label that starts with the visible text (WCAG 2.5.3):
 * `showAll` names what it shows, e.g. "savings goals" → "Show all savings goals" /
 * "Alle anzeigen: Sparziele".
 *
 * ```html
 * <ft-section-header [title]="t('…')" [showAll]="t('…')" (showAllClick)="openList()" />
 * <ft-section-header [title]="t('…')" [addLabel]="t('…')" (addClick)="openSheet()" />
 * ```
 */
@Component({
  selector: 'ft-section-header',
  imports: [PnButton, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ft-section-header' },
  template: `
    @switch (level()) {
      @case (3) {
        <h3 class="ft-section-title t-title-3">{{ title() }}</h3>
      }
      @case (4) {
        <h4 class="ft-section-title t-title-3">{{ title() }}</h4>
      }
      @case (5) {
        <h5 class="ft-section-title t-title-3">{{ title() }}</h5>
      }
      @case (6) {
        <h6 class="ft-section-title t-title-3">{{ title() }}</h6>
      }
      @default {
        <h2 class="ft-section-title t-title-3">{{ title() }}</h2>
      }
    }
    <ng-container *transloco="let t">
      @if (showAll(); as what) {
        <button
          pnButton
          variant="plain"
          size="sm"
          [attr.aria-label]="t('common.showAllLabel', { what })"
          (click)="showAllClick.emit()"
        >
          {{ t('common.showAll') }}
        </button>
      }
    </ng-container>
    @if (addLabel(); as label) {
      <button pnButton variant="tinted" size="sm" (click)="addClick.emit()">{{ label }}</button>
    }
  `,
})
export class SectionHeader {
  readonly title = input.required<string>();
  /** Heading level of the title; 2 for a section directly on the page. */
  readonly level = input<SectionLevel>(2);
  /** What "Show all" shows, for its screen-reader label ("savings goals"); shows the button. */
  readonly showAll = input<string>();
  /** Visible label of the "Add …" button ("Add savings rate"); shows the button. */
  readonly addLabel = input<string>();
  readonly showAllClick = output();
  readonly addClick = output();
}
