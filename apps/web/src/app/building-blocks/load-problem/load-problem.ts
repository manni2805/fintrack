import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  booleanAttribute,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { type ApiError, isUnanswered } from '../../core/api/api-error';
import { errorMessage } from '../../core/api/error-message';
import { Connectivity } from '../../core/network/connectivity';
import { readAgain } from '../../core/network/read-again';
import { PageFocus } from '../page-focus/page-focus';

/**
 * Why a page has nothing to show (states.md): “Not found” with a way back for a 404 – the record is
 * missing, in another household or hidden –, “Not available offline” with a way back, or the error
 * with “Retry”. Without a connection there is nothing to retry: the page reads again by itself as soon
 * as FinTrack answers (`readAgain()`); if the button had the focus then, the title of the page gets it.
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
      } @else if (notAvailable()) {
        <pn-empty-state icon="wifi-off" [title]="t('offline.notAvailable.title')">
          {{ t(offlineReason()) }}
          @if (!noBack()) {
            <button pnButton pnAction variant="tinted" type="button" (click)="back.emit()">
              {{ t('common.back') }}
            </button>
          }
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
  /** Where nothing leads back: the start page, and a sheet, which has “Close”. */
  readonly noBack = input(false, { transform: booleanAttribute });
  /** Entries of a list are missing, not the page. */
  readonly entries = input(false, { transform: booleanAttribute });
  /** Why the page cannot be read offline, if it never can: a key instead of “not opened yet”. */
  readonly offlineText = input<string>();
  readonly retry = output();
  readonly back = output();

  private readonly online = inject(Connectivity).online;
  protected readonly notAvailable = computed(() => isUnanswered(this.error()) && !this.online());
  protected readonly offlineReason = computed(
    () =>
      this.offlineText() ??
      (this.entries() ? 'offline.notAvailable.entries' : 'offline.notAvailable.body'),
  );
  protected readonly message = computed(() => errorMessage(this.error()));
  protected readonly again = (): void => this.retry.emit();

  constructor() {
    const document = inject(DOCUMENT);
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const focus = inject(PageFocus);
    let hadFocus = false;
    readAgain(() => (hadFocus = host.contains(document.activeElement)));
    inject(DestroyRef).onDestroy(() => {
      if (hadFocus) focus.keep();
    });
  }
}
