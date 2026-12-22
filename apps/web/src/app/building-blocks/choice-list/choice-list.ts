import {
  afterNextRender,
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  inject,
  Injector,
  input,
  output,
  viewChildren,
} from '@angular/core';
import { PnIcon } from '@manni2805/pane/icon';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  /** An explanation, on its own lines below the label. */
  text?: string;
}

let nextId = 0;

/**
 * One choice out of a few as rows of a list, each with a title and, if wanted, an explanation; the
 * chosen row is marked and has a tick.
 *
 * The rows are the looks, native radios of one name are the behaviour: one tab stop, arrow keys and
 * the spoken state come from the browser. The label of a radio covers its whole row. The row itself
 * has no click listener, which would make Pane render it as a button.
 */
@Component({
  selector: 'ft-choice-list',
  imports: [PnIcon, PnList, PnListRow],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pn-list
      role="radiogroup"
      [header]="label()"
      [attr.aria-label]="label()"
      [attr.aria-describedby]="describedBy()"
      [attr.aria-disabled]="disabled() || null"
    >
      @for (option of options(); track option.value; let index = $index) {
        @let id = name + '-' + index;
        @let chosen = option.value === value();
        <pn-list-row class="ft-choice" [selected]="chosen" [disabled]="disabled()">
          <span pnTitle class="ft-row-title-wrap">
            <input
              #radio
              type="radio"
              class="ft-visually-hidden"
              [id]="id"
              [name]="name"
              [value]="option.value"
              [checked]="chosen"
              [disabled]="disabled()"
              [attr.aria-describedby]="option.text ? id + '-text' : null"
              (change)="pick(option.value)"
            />
            <label class="ft-choice-label" [for]="id">{{ option.label }}</label>
          </span>
          @if (option.text) {
            <span pnSubtitle [id]="id + '-text'">{{ option.text }}</span>
          }
          @if (chosen) {
            <pn-icon pnTrailing name="check" [size]="20" />
          }
        </pn-list-row>
      }
    </pn-list>
  `,
})
export class ChoiceList<T extends string> {
  /** The small header above the rows, and the name of the group. */
  readonly label = input.required<string>();
  readonly options = input.required<readonly ChoiceOption<T>[]>();
  readonly value = input.required<T>();
  readonly disabled = input(false, { transform: booleanAttribute });
  /** The id of a text about the whole group, e.g. why it is disabled. */
  readonly describedBy = input<string | null>(null);
  readonly valueChange = output<T>();

  private readonly injector = inject(Injector);
  private readonly radios = viewChildren<ElementRef<HTMLInputElement>>('radio');
  protected readonly name = `ft-choice-${++nextId}`;

  protected pick(value: T): void {
    this.valueChange.emit(value);
    // The browser has already moved the choice. If the new value was refused, no binding changes and
    // nothing would move it back.
    afterNextRender(
      { write: () => this.radios().forEach(({ nativeElement: radio }) => this.sync(radio)) },
      { injector: this.injector },
    );
  }

  private sync(radio: HTMLInputElement): void {
    radio.checked = radio.value === this.value();
  }
}
