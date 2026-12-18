import {
  ChangeDetectionStrategy,
  Component,
  type OnInit,
  input,
  model,
  signal,
} from '@angular/core';
import { MAX_CALENDAR_DATE, type RateEndRule } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnDateField } from '@manni2805/pane/date-field';
import { PnFieldGroup } from '@manni2805/pane/field-group';
import { PnRadioGroup } from '@manni2805/pane/radio-group';
import { PnTextField } from '@manni2805/pane/text-field';

/**
 * When a savings rate ends (B06, B07): never, with its goal, on a date or after a number of deposits,
 * with a field only for the last two. What is missing or no number is `''` or `0` in the value; the
 * form checks it.
 */
@Component({
  selector: 'ft-rate-end-field',
  imports: [PnDateField, PnFieldGroup, PnRadioGroup, PnTextField, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ft-stack' },
  template: `
    <ng-container *transloco="let t">
      @let end = type();
      @let groupError = end === 'date' || end === 'count' ? undefined : error();
      <pn-field-group
        [label]="t('rate.end.label')"
        [hint]="end === 'goal' && goalRepeats() ? t('rate.end.goalRepeats') : undefined"
        [error]="groupError"
        [attr.data-invalid]="groupError ? '' : null"
      >
        <pn-radio-group
          [label]="t('rate.end.label')"
          [options]="[
            { value: 'never', label: t('rate.end.never') },
            { value: 'goal', label: t('rate.end.goal') },
            { value: 'date', label: t('rate.end.date') },
            { value: 'count', label: t('rate.end.count') },
          ]"
          [value]="end"
          (valueChange)="type.set($event); update()"
        />
      </pn-field-group>
      @if (end === 'date') {
        <pn-date-field
          name="endDate"
          [label]="t('rate.end.lastDay')"
          [min]="min()"
          [max]="max"
          [error]="error()"
          [value]="date()"
          (valueChange)="date.set($event); update()"
        />
      } @else if (end === 'count') {
        <pn-text-field
          name="endCount"
          inputmode="numeric"
          autocomplete="off"
          [label]="t('rate.end.number')"
          [error]="error()"
          [value]="count()"
          (valueChange)="count.set($event); update()"
        />
      }
    </ng-container>
  `,
})
export class RateEndField implements OnInit {
  readonly value = model<RateEndRule>({ type: 'never' });
  /** The goal starts again after its payout; the rate does not. */
  readonly goalRepeats = input(false);
  /** The earliest date to choose: the first deposit. */
  readonly min = input<string>();
  /** An error of the form; it shows at the date or number, otherwise at the choice. */
  readonly error = input<string>();

  protected readonly max = MAX_CALENDAR_DATE;
  protected readonly type = signal<string | undefined>('never');
  protected readonly date = signal('');
  protected readonly count = signal('');

  ngOnInit(): void {
    const value = this.value();
    this.type.set(value.type);
    if (value.type === 'date') this.date.set(value.date);
    if (value.type === 'count') this.count.set(String(value.count));
  }

  protected update(): void {
    const type = this.type();
    const text = this.count().trim();
    if (type === 'date') this.value.set({ type, date: this.date() });
    else if (type === 'count') {
      this.value.set({ type, count: /^\d+$/.test(text) ? Number(text) : 0 });
    } else this.value.set({ type: type === 'goal' ? 'goal' : 'never' });
  }
}
