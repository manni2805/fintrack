import { ChangeDetectionStrategy, Component, output } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { PnEmptyState } from '@manni2805/pane/empty-state';

/** Instead of the sections when the user switched all of them off (B23), with the way back. */
@Component({
  selector: 'ft-nothing-selected',
  imports: [PnButton, PnEmptyState, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pn-empty-state *transloco="let t" icon="eye" [title]="t('empty.view.title')">
      {{ t('empty.view.body') }}
      <button
        pnButton
        pnAction
        variant="tinted"
        type="button"
        aria-haspopup="dialog"
        (click)="choose.emit()"
      >
        {{ t('view.title') }}
      </button>
    </pn-empty-state>
  `,
})
export class NothingSelected {
  readonly choose = output();
}
