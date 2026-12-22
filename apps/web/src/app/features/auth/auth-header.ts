import { ChangeDetectionStrategy, Component, booleanAttribute, input, output } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnIconButton } from '@manni2805/pane/icon-button';
import { PnTooltip } from '@manni2805/pane/tooltip';

/**
 * The header of a page before the sign-in (`_foundations.md` → Pages before the sign-in): Back, the
 * large title below it, and the first sentence of the page as content. It scrolls away with the
 * page. Without `back` its place stays free, so the title does not jump when a step has no way back.
 */
@Component({
  selector: 'ft-auth-header',
  imports: [PnIconButton, PnTooltip, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ft-auth-header' },
  template: `
    <div class="ft-auth-bar" *transloco="let t">
      @if (back()) {
        <pn-tooltip side="bottom" [label]="t('common.back')">
          <button
            pnIconButton
            type="button"
            icon="chevron-left"
            [label]="t('common.back')"
            (click)="navigate.emit()"
          ></button>
        </pn-tooltip>
      }
    </div>
    <h1 class="t-title-1">{{ title() }}</h1>
    <ng-content />
  `,
})
export class AuthHeader {
  readonly title = input.required<string>();
  /** Shows the Back button. */
  readonly back = input(true, { transform: booleanAttribute });
  readonly navigate = output();
}
