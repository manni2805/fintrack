import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnEmptyState } from '@manni2805/pane/empty-state';

/** S09 and S12 in a shared household into which nobody shares a tax exemption. */
@Component({
  selector: 'ft-nothing-shared',
  imports: [PnEmptyState, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pn-empty-state icon="percent" [title]="t('empty.exemptionShared.title')" *transloco="let t">
      {{ t('empty.exemptionShared.body') }}
    </pn-empty-state>
  `,
})
export class NothingShared {}
