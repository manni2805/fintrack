import {
  ChangeDetectionStrategy,
  Component,
  type OnInit,
  booleanAttribute,
  computed,
  inject,
  input,
  model,
  signal,
} from '@angular/core';
import {
  MAX_REPEAT_EVERY,
  RATE_RHYTHM_TYPES,
  REPEAT_TYPES,
  REPEAT_UNITS,
  type RepeatRule,
  type RepeatType,
  type RepeatUnit,
} from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { type PnSelectOption, PnSelect } from '@manni2805/pane/select';
import { PnTextField } from '@manni2805/pane/text-field';
import { LanguageService } from '../../i18n/language.service';

/** How the rhythms without a word of their own in `rhythm.*` are called in the select. */
const LABELS: Partial<Record<RepeatType, string>> = {
  none: 'goal.dontRepeat',
  custom: 'goal.custom',
};

/**
 * How often a savings goal repeats (B01, B02): not, weekly to yearly, or “Custom” every 1 to 999
 * days, weeks, months or years. The value is `undefined` while that number is not valid. With
 * `always` it is the rhythm of a savings rate (B06, B07), which cannot be without one.
 */
@Component({
  selector: 'ft-repeat-field',
  imports: [PnSelect, PnTextField, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ft-stack' },
  template: `
    <ng-container *transloco="let t">
      <pn-select
        name="repeat"
        [label]="t(always() ? 'goal.field.rhythm' : 'goal.field.repeat')"
        [hint]="hint()"
        [options]="types()"
        [error]="custom() ? undefined : error()"
        [value]="type()"
        (valueChange)="type.set($event); update()"
      />
      @if (custom()) {
        <div class="ft-field-pair">
          <pn-text-field
            name="every"
            inputmode="numeric"
            autocomplete="off"
            [label]="t('goal.field.every')"
            [error]="error()"
            [value]="every()"
            (valueChange)="every.set($event); update()"
          />
          <pn-select
            name="unit"
            [label]="t('goal.field.unit')"
            [options]="units()"
            [value]="unit()"
            (valueChange)="unit.set($event); update()"
          />
        </div>
      }
    </ng-container>
  `,
})
export class RepeatField implements OnInit {
  readonly value = model<RepeatRule | undefined>({ type: 'none' });
  readonly always = input(false, { transform: booleanAttribute });
  readonly hint = input<string>();
  /** An error of the form; it shows at the number of “Custom”, otherwise at the rhythm. */
  readonly error = input<string>();

  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);

  protected readonly type = signal<string | undefined>('none');
  protected readonly every = signal('1');
  protected readonly unit = signal<string | undefined>('month');
  protected readonly custom = computed(() => this.type() === 'custom');
  protected readonly types = computed<PnSelectOption[]>(() =>
    (this.always() ? RATE_RHYTHM_TYPES : REPEAT_TYPES).map((value) => ({
      value,
      label: this.text(LABELS[value] ?? `rhythm.${value}`),
    })),
  );
  protected readonly units = computed<PnSelectOption[]>(() =>
    REPEAT_UNITS.map((value) => ({ value, label: this.text(`goal.unit.${value}`) })),
  );

  ngOnInit(): void {
    const value = this.value();
    if (!value) return;
    this.type.set(value.type);
    if (value.type !== 'custom') return;
    this.every.set(String(value.every));
    this.unit.set(value.unit);
  }

  protected update(): void {
    const type = this.type() as RepeatType;
    if (type !== 'custom') return this.value.set({ type });
    const text = this.every().trim();
    const every = /^\d+$/.test(text) ? Number(text) : 0;
    this.value.set(
      every >= 1 && every <= MAX_REPEAT_EVERY
        ? { type, every, unit: this.unit() as RepeatUnit }
        : undefined,
    );
  }

  private text(key: string): string {
    this.language.lang();
    return this.transloco.translate(key);
  }
}
