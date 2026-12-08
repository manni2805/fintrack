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
import {
  PnButton,
  PnIcon,
  PnList,
  PnListRow,
  PnSheetComponent,
  PnSheetOffline,
} from '@manni2805/pane';

/** `household_member.role`: admins are shown as "Manager" / "Verwalter". */
export type HouseholdRole = 'admin' | 'member';

/**
 * A household as the switcher shows it. A view model of the web app; the household API slice will
 * bring the shared types (`GET /api/households`: own households with role).
 */
export interface HouseholdView {
  id: string;
  /** `null` for the untouched private household, shown as `household.privateName`. */
  name: string | null;
  isPrivate: boolean;
  /** Members including the user. */
  memberCount: number;
  /** The user's role in this household. */
  role: HouseholdRole;
}

/**
 * Where the switcher sits (_foundations → Navigation): `title` in the `[pnSubtitle]` slot of the
 * large `pn-nav-bar` (phone and narrow rail, hidden from 1200 px); `sidebar` in the `[pnHeader]`
 * slot of `pn-app-shell` after the app mark (the rail shows only the first header element).
 */
export type HouseholdSwitcherPlacement = 'title' | 'sidebar';

let nextId = 0;

/**
 * The household switcher: the active household's name with a chevron ("Private ⌄", S01, S02, S06,
 * S09, S13) that opens B17 "Switch household" as a declarative Pane sheet. The sheet lists the
 * households (`pn-list-row` with "Only for you" or "3 members · Manager", the active one `selected`
 * with a tick) and "Create household" (`tinted lg block`).
 *
 * Presentational: it emits `choose` with the id of another household and `create` for B18; the page
 * switches (clears the cache, `PATCH /api/me/preferences`) and opens B18. Choosing the active
 * household again only closes the sheet. Offline the rows stay visible but do not switch (Pane's
 * list row has no disabled state), "Create household" is disabled and the offline line names the
 * reason.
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
  imports: [
    PnButton,
    PnIcon,
    PnList,
    PnListRow,
    PnSheetComponent,
    PnSheetOffline,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': 'classes()' },
  template: `
    <ng-container *transloco="let t">
      @let current = active();
      @let currentName = current ? nameOf(current, t('household.privateName')) : '';
      <button
        pnButton
        variant="plain"
        size="sm"
        type="button"
        aria-haspopup="dialog"
        [attr.aria-expanded]="open()"
        [attr.aria-label]="t('household.switchLabel', { name: currentName })"
        (click)="open.set(true)"
      >
        {{ currentName }}<pn-icon name="chevron-down" [size]="16" />
      </button>

      <pn-sheet [title]="t('household.switch')" [open]="open()" (closed)="open.set(false)">
        <pn-list>
          @for (household of households(); track household.id) {
            @let name = nameOf(household, t('household.privateName'));
            @let summary =
              household.isPrivate
                ? t('household.onlyForYou')
                : household.role === 'admin'
                  ? t('household.membersWithRole', {
                      members: t('household.members', { n: household.memberCount }),
                      role: t('household.role.admin'),
                    })
                  : t('household.members', { n: household.memberCount });
            @let selected = household.id === activeId();
            @if (offline()) {
              <pn-list-row [title]="name" [subtitle]="summary" [selected]="selected">
                @if (selected) {
                  <pn-icon pnTrailing name="check" [size]="20" />
                }
              </pn-list-row>
            } @else {
              <pn-list-row
                [title]="name"
                [subtitle]="summary"
                [selected]="selected"
                (click)="pick(household.id)"
              >
                @if (selected) {
                  <pn-icon pnTrailing name="check" [size]="20" />
                }
              </pn-list-row>
            }
          }
        </pn-list>
        @if (offline()) {
          <p pnActions pnSheetOffline [id]="offlineId">{{ t('offline.sheetHint') }}</p>
        }
        @if (canCreate()) {
          <button
            pnActions
            pnButton
            variant="tinted"
            size="lg"
            block
            type="button"
            [disabled]="offline()"
            [attr.aria-describedby]="offline() ? offlineId : null"
            (click)="startCreate()"
          >
            {{ t('household.create') }}
          </button>
        }
      </pn-sheet>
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

  protected readonly open = signal(false);
  protected readonly offlineId = `ft-household-offline-${++nextId}`;
  protected readonly active = computed(() =>
    this.households().find((household) => household.id === this.activeId()),
  );
  protected readonly classes = computed(
    () => `ft-household-switcher ft-household-switcher-${this.placement()}`,
  );

  /** The name of a household; the untouched private household gets the translated default. */
  protected nameOf(household: HouseholdView, privateName: string): string {
    return household.name ?? privateName;
  }

  protected pick(id: string): void {
    this.open.set(false);
    if (id !== this.activeId()) this.choose.emit(id);
  }

  protected startCreate(): void {
    this.open.set(false);
    this.create.emit();
  }
}
