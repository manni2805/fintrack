import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { ExemptionHolderInfo } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';

/**
 * “View only. Shared by …” above the tax exemption of a holder in a shared household (S09, S10, S12).
 * The API leaves the name out for the user's own, which are shared by the user.
 */
@Component({
  selector: 'ft-shared-banner',
  imports: [PnBanner, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pn-banner tone="info" *transloco="let t">
      @if (holder().sharedByName; as name) {
        {{ t('exemption.shared.by', { name }) }}
      } @else {
        {{ t('exemption.shared.byYou') }}
      }
    </pn-banner>
  `,
})
export class SharedBanner {
  readonly holder = input.required<Pick<ExemptionHolderInfo, 'sharedByName'>>();
}
