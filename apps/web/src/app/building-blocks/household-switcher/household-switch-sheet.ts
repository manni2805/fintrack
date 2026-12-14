import {
  ChangeDetectionStrategy,
  Component,
  booleanAttribute,
  input,
  model,
  output,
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

/** A household as the switcher shows it (`GET /api/households`: own households with role). */
export interface HouseholdView {
  id: string;
  /** `null` for the untouched private household, shown as `household.privateName`. */
  name: string | null;
  isPrivate: boolean;
  /** Members including the user; `null` while the list is not loaded (only the role is shown). */
  memberCount: number | null;
  /** The user's role in this household. */
  role: HouseholdRole;
}

let nextId = 0;

/**
 * B17 "Switch household" as a declarative Pane sheet, so its rows and title follow the household
 * list and a language switch while it is open. It lists the households (`pn-list-row` with "Only
 * for you" or "3 members · Manager", the active one `selected` with a tick) and "Create household"
 * (`tinted lg block`). Presentational: it emits `choose` with the id of another household and
 * `create`; choosing the active household again only closes it. Offline the rows stay visible but
 * do not switch (Pane's list row has no disabled state), "Create household" is disabled and the
 * offline line names the reason. Used by the household switcher and by S13's "Switch household".
 */
@Component({
  selector: 'ft-household-switch-sheet',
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
  template: `
    <pn-sheet
      [title]="t('household.switch')"
      [open]="open()"
      (closed)="open.set(false)"
      *transloco="let t"
    >
      <pn-list>
        @for (household of households(); track household.id) {
          @let name = household.name ?? t('household.privateName');
          @let role = t('household.role.' + household.role);
          @let summary =
            household.isPrivate
              ? t('household.onlyForYou')
              : household.memberCount === null
                ? role
                : household.role === 'admin'
                  ? t('household.membersWithRole', {
                      members: t('household.members', { n: household.memberCount }),
                      role,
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
  `,
})
export class HouseholdSwitchSheet {
  /** The user's households in the order of `GET /api/households`. */
  readonly households = input.required<readonly HouseholdView[]>();
  /** Id of the active household (`user_preferences.active_household_id`). */
  readonly activeId = input.required<string>();
  /** Offline: switching and creating need a connection (B17). */
  readonly offline = input(false, { transform: booleanAttribute });
  /** Shows "Create household". */
  readonly canCreate = input(true, { transform: booleanAttribute });
  readonly open = model(false);

  /** The id of the household the user chose (never the active one). */
  readonly choose = output<string>();
  /** "Create household" was pressed: the page opens B18. */
  readonly create = output();

  protected readonly offlineId = `ft-household-offline-${++nextId}`;

  protected pick(id: string): void {
    this.open.set(false);
    if (id !== this.activeId()) this.choose.emit(id);
  }

  protected startCreate(): void {
    this.open.set(false);
    this.create.emit();
  }
}
