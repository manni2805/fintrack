import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnIconButton, PnNavBar, PnTooltip } from '@manni2805/pane';

/**
 * The compact nav bar of a sub-page (`pn-nav-bar mode="inline"`): its title is the page's h1;
 * with `back` it gets the Back icon button with its tooltip in the leading slot.
 */
@Component({
  selector: 'ft-back-bar',
  imports: [PnIconButton, PnNavBar, PnTooltip, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pn-nav-bar mode="inline" [title]="title()" *transloco="let t">
      @if (back()) {
        <pn-tooltip pnLeading [label]="t('common.back')">
          <button
            pnIconButton
            icon="chevron-left"
            [label]="t('common.back')"
            (click)="navigate.emit()"
          ></button>
        </pn-tooltip>
      }
    </pn-nav-bar>
  `,
})
export class BackBar {
  readonly title = input.required<string>();
  /** Shows the Back button. */
  readonly back = input(true);
  readonly navigate = output();
}
