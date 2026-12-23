import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { CLOCK } from '../../core/clock';
import { FormatService } from '../../core/format/format.service';
import { HouseholdDay } from '../../core/households/household-day';
import { TimeZones, utcOffset } from '../../core/time-zone/time-zones';

/**
 * Which day counts, below a date of the household (ADR 0032): “The household’s day counts: in
 * Tokyo, today is 15 December.” Only while the clock of the device shows another time than the one
 * of the household; Vienna and Berlin are two names for the same day.
 */
@Component({
  selector: 'ft-household-day-note',
  imports: [TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ft-household-day-note' },
  template: `
    <ng-container *transloco="let t">
      @if (elsewhere()) {
        <p class="t-footnote">
          {{
            t('timeZone.dayNote', {
              city: zones.city(day.timeZone()),
              date: format.date(day.today()),
            })
          }}
        </p>
      }
    </ng-container>
  `,
})
export class HouseholdDayNote {
  private readonly now = inject(CLOCK);
  protected readonly day = inject(HouseholdDay);
  protected readonly zones = inject(TimeZones);
  protected readonly format = inject(FormatService);
  protected readonly elsewhere = computed(
    () => utcOffset(this.day.timeZone(), this.now()) !== utcOffset(this.zones.device(), this.now()),
  );
}
