import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { PnChip } from '@manni2805/pane/chip';
import { PnFieldGroup } from '@manni2805/pane/field-group';

export interface ChipOption<T extends string | number> {
  value: T;
  label: string;
}

/**
 * Pane chips as a single choice in a form, e.g. the target date of a goal or the date of a booking:
 * a labelled group in which exactly one chip is selected. Pane's chips toggle on their own, so a
 * tap on the selected one keeps it.
 */
@Component({
  selector: 'ft-choice-chips',
  imports: [PnChip, PnFieldGroup],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pn-field-group
      [label]="label()"
      [hint]="hint()"
      [error]="error()"
      [attr.data-invalid]="error() ? '' : null"
    >
      <div class="ft-chips">
        @for (option of options(); track option.value) {
          <pn-chip
            #chip
            [selected]="value() === option.value"
            (selectedChange)="choose(option.value, chip)"
            >{{ option.label }}</pn-chip
          >
        }
      </div>
    </pn-field-group>
  `,
})
export class ChoiceChips<T extends string | number> {
  readonly label = input.required<string>();
  readonly options = input.required<readonly ChipOption<T>[]>();
  readonly value = model.required<T>();
  readonly hint = input<string>();
  /** Replaces the hint and marks the group for `errorFocus()`. */
  readonly error = input<string>();

  protected choose(value: T, chip: PnChip): void {
    chip.selected.set(true);
    this.value.set(value);
  }
}
