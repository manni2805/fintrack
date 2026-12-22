import { ChangeDetectionStrategy, Component, booleanAttribute, input } from '@angular/core';
import { PnIcon } from '@manni2805/pane/icon';

/**
 * FinTrack's logo in the sidebar head and, `large`, above the name on A01: the piggy bank (a FinTrack icon) in `on-accent` on a tile in
 * the current accent, as in the reference prototype. The tile follows the chosen accent and dark
 * mode through the tokens.
 *
 * In the sidebar the logo names the app for screen readers (`label`); the visible name next to it is
 * hidden from them, and the narrow rail shows only the first element of the head – the logo. Without a
 * `label` it is decorative, as next to the heading of A01.
 */
@Component({
  selector: 'ft-app-mark',
  imports: [PnIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span
      class="ft-app-mark"
      [class.ft-app-mark-large]="large()"
      [attr.role]="label() ? 'img' : null"
      [attr.aria-label]="label()"
      [attr.aria-hidden]="label() ? null : true"
    >
      <pn-icon name="piggy-bank" [size]="large() ? 32 : 18" />
    </span>
  `,
})
export class AppMark {
  readonly label = input<string>();
  readonly large = input(false, { transform: booleanAttribute });
}
