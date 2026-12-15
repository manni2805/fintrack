import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { PnIcon } from '@manni2805/pane/icon';

/**
 * FinTrack's logo in the sidebar head: the piggy bank (a FinTrack icon) in `on-accent` on a tile in
 * the current accent, as in the reference prototype. The tile follows the chosen accent and dark
 * mode through the tokens.
 *
 * The logo names the app for screen readers (`label`); the visible name next to it is hidden from
 * them, and the narrow rail shows only the first element of the head – the logo.
 */
@Component({
  selector: 'ft-app-mark',
  imports: [PnIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="ft-app-mark" role="img" [attr.aria-label]="label()">
      <pn-icon name="piggy-bank" [size]="18" />
    </span>
  `,
})
export class AppMark {
  readonly label = input.required<string>();
}
