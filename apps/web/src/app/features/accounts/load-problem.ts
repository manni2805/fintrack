import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import type { ApiError } from '../../core/api/api-error';
import { errorMessage } from '../../core/api/error-message';
import { Connectivity } from '../../core/network/connectivity';

/**
 * Why a page has nothing to show (states.md): “Not found” with a way back for a 404 – the record is
 * missing, in another household or hidden –, “Not available offline”, or the error with “Retry”.
 */
@Component({
  selector: 'ft-load-problem',
  imports: [PnBanner, PnButton, PnEmptyState, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      @if (error().status === 404) {
        <pn-empty-state icon="search" [title]="t('error.notFound.title')">
          {{ t('error.notFound.body') }}
          <button pnButton pnAction variant="tinted" type="button" (click)="back.emit()">
            {{ t('common.back') }}
          </button>
        </pn-empty-state>
      } @else if (error().status === 0 && !online()) {
        <pn-empty-state icon="wifi-off" [title]="t('offline.notAvailable.title')">
          {{ t('offline.notAvailable.body') }}
        </pn-empty-state>
      } @else {
        <pn-banner tone="danger" [action]="{ label: t('common.retry'), onClick: again }">
          {{ t(message().key, message().params) }}
        </pn-banner>
      }
    </ng-container>
  `,
})
export class LoadProblem {
  readonly error = input.required<ApiError>();
  readonly retry = output();
  readonly back = output();

  protected readonly online = inject(Connectivity).online;
  protected readonly message = computed(() => errorMessage(this.error()));
  protected readonly again = (): void => this.retry.emit();
}
