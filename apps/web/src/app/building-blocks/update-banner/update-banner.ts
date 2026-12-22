import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { Connectivity } from '../../core/network/connectivity';
import { AppUpdate } from '../../core/update/app-update';
import { PageFocus } from '../page-focus/page-focus';

/**
 * Says at the top of the page that a new version of FinTrack is ready, or that the running one is
 * broken (states.md → New version). A banner and not a toast: it is a state that stays, and any
 * other toast would replace it (Pane Toast, Banner).
 *
 * Only “Reload” loads the page again. The message waits while the page has input that is not saved
 * (`unsaved`), and offline it leaves the place to `ft-offline-banner`: a page has one banner at most.
 */
@Component({
  selector: 'ft-update-banner',
  imports: [PnBanner, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shown(); as state) {
      <pn-banner
        class="ft-update-banner"
        *transloco="let t"
        [tone]="state === 'ready' ? 'info' : 'warning'"
        [title]="t(state === 'ready' ? 'update.ready.title' : 'update.broken.title')"
        [action]="{ label: t('update.reload'), onClick: reload }"
        [secondaryAction]="
          state === 'ready' ? { label: t('common.later'), onClick: later } : undefined
        "
      >
        {{ t(state === 'ready' ? 'update.ready.body' : 'update.broken.body') }}
      </pn-banner>
    }
  `,
})
export class UpdateBanner {
  /** The page has input that would be lost. */
  readonly unsaved = input(false);

  private readonly update = inject(AppUpdate);
  private readonly online = inject(Connectivity).online;
  private readonly focus = inject(PageFocus);

  protected readonly shown = computed(() =>
    this.online() && !this.unsaved() ? this.update.state() : null,
  );
  protected readonly reload = (): void => this.update.reload();
  protected readonly later = (): void => {
    this.update.later();
    this.focus.keep();
  };
}
