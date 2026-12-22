import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { FormatService } from '../../core/format/format.service';
import { Connectivity } from '../../core/network/connectivity';
import { DataAge } from '../../core/offline/data-age';

/**
 * The line at the top of a page while FinTrack cannot be reached (states.md → Offline): why, from when
 * the data is, and that nothing can be changed until then. The time is that of the oldest answer the page
 * shows (`DataAge`). The page shows it only while `Connectivity.online()` is false.
 */
@Component({
  selector: 'ft-offline-banner',
  imports: [PnBanner, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pn-banner tone="warning" *transloco="let t" [title]="t(texts().title)">
      <span [attr.id]="hintId()">{{
        when() ? t(texts().asOf, { when: when() }) : t(texts().hint)
      }}</span>
    </pn-banner>
  `,
})
export class OfflineBanner {
  /** For a disabled control that this text explains (`aria-describedby`). */
  readonly hintId = input<string>();

  private readonly network = inject(Connectivity).network;
  private readonly age = inject(DataAge);
  private readonly format = inject(FormatService);

  protected readonly texts = computed(() =>
    this.network()
      ? {
          title: 'offline.unreachable.title',
          asOf: 'offline.unreachable.asOf',
          hint: 'offline.unreachable.hint',
        }
      : { title: 'offline.title', asOf: 'offline.asOf', hint: 'offline.sheetHint' },
  );
  protected readonly when = computed(() => {
    const oldest = this.age.oldest();
    return oldest === null ? null : this.format.asOf(new Date(oldest));
  });
}
