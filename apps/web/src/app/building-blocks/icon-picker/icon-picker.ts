import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  afterRenderEffect,
  computed,
  forwardRef,
  input,
  model,
  signal,
  viewChildren,
} from '@angular/core';
import { type ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { GOAL_ICONS } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnIcon } from '@manni2805/pane/icon';

/** Keys that move the selection: by one (both axes, like a native radio group) or to an end. */
const STEPS: Readonly<Record<string, number>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

/**
 * The icon of a savings goal (B01, B02): the icons in `GOAL_ICONS`, on a phone as one
 * swipeable row, from 840 px wrapped, with the semantics of a radio group – one tab stop (the selected icon, otherwise the first), arrow
 * keys move and select (wrapping at the ends), Home and End jump. The selected icon is scrolled
 * into view when the picker opens and when the keyboard moves on.
 *
 * Works with a form control (`formControlName="icon"`) or `[(value)]`. Like Pane's `RadioGroup`,
 * `label` names the group for screen readers and the visible label comes from a `pn-field-group`
 * around it:
 *
 * ```html
 * <pn-field-group [label]="t('goal.icon')">
 *   <ft-icon-picker [label]="t('goal.icon')" formControlName="icon" />
 * </pn-field-group>
 * ```
 */
@Component({
  selector: 'ft-icon-picker',
  imports: [PnIcon, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => IconPicker), multi: true },
  ],
  host: {
    class: 'ft-icon-picker',
    role: 'radiogroup',
    '[attr.aria-label]': 'label()',
    '[attr.aria-disabled]': 'disabled() || null',
    '(focusout)': 'blurred($event)',
  },
  template: `
    <div class="ft-icon-picker-row" *transloco="let t">
      @for (icon of icons; track icon; let i = $index) {
        <button
          #option
          type="button"
          role="radio"
          class="ft-icon-option"
          [attr.aria-checked]="i === selected()"
          [attr.aria-label]="t('goal.icons.' + icon)"
          [tabIndex]="i === tabStop() ? 0 : -1"
          [disabled]="disabled()"
          (click)="choose(i)"
          (keydown)="key($event, i)"
        >
          <pn-icon [name]="icon" [size]="22" />
        </button>
      }
    </div>
  `,
})
export class IconPicker implements ControlValueAccessor {
  /** Name of the group for screen readers; the same text as the visible label. */
  readonly label = input.required<string>();
  /** The chosen icon: a name from `GOAL_ICONS`, or `null`. */
  readonly value = model<string | null>(null);

  protected readonly icons = GOAL_ICONS;
  protected readonly disabled = signal(false);
  private readonly options = viewChildren<ElementRef<HTMLButtonElement>>('option');

  /** Index of the chosen icon, -1 for none (also for a name that is not in the list). */
  protected readonly selected = computed(() => this.icons.indexOf(this.value() as never));
  protected readonly tabStop = computed(() => Math.max(this.selected(), 0));

  private onChange: (icon: string) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  constructor() {
    // On open and after every change: show the chosen icon in the middle of the row. `nearest`
    // keeps the page (or the sheet) where it is.
    afterRenderEffect(() => {
      const option = this.options()[this.selected()];
      option?.nativeElement.scrollIntoView?.({ block: 'nearest', inline: 'center' });
    });
  }

  writeValue(icon: string | null): void {
    this.value.set(icon ?? null);
  }

  registerOnChange(fn: (icon: string) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.disabled.set(disabled);
  }

  protected choose(index: number): void {
    const icon = this.icons[index];
    if (icon === undefined || index === this.selected()) return;
    this.value.set(icon);
    this.onChange(icon);
  }

  protected key(event: KeyboardEvent, index: number): void {
    const count = this.icons.length;
    const step = STEPS[event.key];
    let next: number;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = count - 1;
    else if (step !== undefined) next = (index + step + count) % count;
    else return;
    event.preventDefault();
    this.choose(next);
    this.options()[next]?.nativeElement.focus();
  }

  protected blurred(event: FocusEvent): void {
    // Moving between the icons keeps the focus in the group; only leaving it counts as touched.
    const next = event.relatedTarget;
    const host = event.currentTarget;
    if (next instanceof Node && host instanceof Node && host.contains(next)) return;
    this.onTouched();
  }
}
