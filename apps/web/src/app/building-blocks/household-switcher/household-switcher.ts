import {
  ChangeDetectionStrategy,
  Component,
  booleanAttribute,
  computed,
  input,
  output,
  signal,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { PnIcon } from '@manni2805/pane/icon';
import { type HouseholdView, HouseholdSwitchSheet } from './household-switch-sheet';

export type { HouseholdRole, HouseholdView } from './household-switch-sheet';

/**
 * Where the switcher sits (_foundations → Navigation): `title` in the `[pnSubtitle]` slot of the
 * large `pn-nav-bar` (phone and narrow rail, hidden from 1200 px); `sidebar` in the `[pnHeader]`
 * slot of `pn-app-shell` after the app mark (the rail shows only the first header element).
 */
export type HouseholdSwitcherPlacement = 'title' | 'sidebar';

/**
 * The household switcher: the active household's name with a chevron ("Private ⌄", S01, S02, S06,
 * S09, S13) that opens B17 "Switch household" (`ft-household-switch-sheet`, a declarative Pane
 * sheet).
 *
 * Presentational: it emits `choose` with the id of another household and `create` for B18; the page
 * switches (clears the cache, `PATCH /api/me/preferences`) and opens B18.
 *
 * ```html
 * <pn-nav-bar mode="large" [title]="t('nav.overview')">
 *   <ft-household-switcher pnSubtitle [households]="households()" [activeId]="activeId()"
 *     [offline]="offline()" (choose)="switchTo($event)" (create)="createHousehold()" />
 * </pn-nav-bar>
 * <pn-app-shell …>
 *   <img pnHeader … />  <!-- the app mark first: the narrow rail shows only it -->
 *   <ft-household-switcher pnHeader placement="sidebar" … />
 * </pn-app-shell>
 * ```
 */
@Component({
  selector: 'ft-household-switcher',
  imports: [HouseholdSwitchSheet, PnButton, PnIcon, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': 'classes()' },
  template: `
    <ng-container *transloco="let t">
      @let current = active();
      @let currentName = current ? (current.name ?? t('household.privateName')) : '';
      <button
        pnButton
        variant="plain"
        size="sm"
        type="button"
        aria-haspopup="dialog"
        [attr.aria-expanded]="open()"
        [attr.aria-label]="t('household.switchLabel', { name: currentName })"
        (click)="show()"
      >
        {{ currentName }}<pn-icon name="chevron-down" [size]="16" />
      </button>

      <ft-household-switch-sheet
        [households]="households()"
        [activeId]="activeId()"
        [offline]="offline()"
        [canCreate]="canCreate()"
        [(open)]="open"
        (choose)="choose.emit($event)"
        (create)="create.emit()"
      />
    </ng-container>
  `,
})
export class HouseholdSwitcher {
  /** The user's households in the order of `GET /api/households`. */
  readonly households = input.required<readonly HouseholdView[]>();
  /**
   * Id of the active household (`user_preferences.active_household_id`); one of `households`, or
   * the button shows no name.
   */
  readonly activeId = input.required<string>();
  readonly placement = input<HouseholdSwitcherPlacement>('title');
  /** Offline: switching and creating need a connection (B17). */
  readonly offline = input(false, { transform: booleanAttribute });
  /** Shows "Create household" in the sheet. */
  readonly canCreate = input(true, { transform: booleanAttribute });

  /** The id of the household the user chose (never the active one). */
  readonly choose = output<string>();
  /** "Create household" was pressed: the page opens B18. */
  readonly create = output();
  /** The sheet opens: the page may read the households again (fresh member counts). */
  readonly opened = output();

  protected readonly open = signal(false);
  protected readonly active = computed(() =>
    this.households().find((household) => household.id === this.activeId()),
  );
  protected readonly classes = computed(
    () => `ft-household-switcher ft-household-switcher-${this.placement()}`,
  );

  protected show(): void {
    this.open.set(true);
    this.opened.emit();
  }
}
