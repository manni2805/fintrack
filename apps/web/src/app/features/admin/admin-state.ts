import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { OfflineBanner } from '../../building-blocks/offline-banner/offline-banner';
import { Connectivity } from '../../core/network/connectivity';
import type { AdminRead } from './admin-read';

/**
 * The states every page of the administration shares, around its content: “No access” for everybody
 * but the administrator, loading, the error with “Retry”, and “Not available offline”, as nothing of
 * it is kept on the device (ADR 0030). A page that is open when the connection goes stays, with the
 * offline line above it. The content is shown once there is data; it guards itself with `read.data()`.
 */
@Component({
  selector: 'ft-admin-state',
  imports: [LoadProblem, OfflineBanner, PnButton, PnEmptyState, PnSkeleton, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      @if (!read().allowed()) {
        <pn-empty-state icon="lock" [title]="t('admin.noAccess.title')">
          {{ t('admin.noAccess.body') }}
        </pn-empty-state>
      } @else if (read().data() !== null) {
        @if (!online()) {
          <ft-offline-banner [hintId]="hintId()" />
        } @else if (read().error(); as error) {
          <ft-load-problem [error]="error" (retry)="read().retry()" (back)="back.emit()" />
        }
        <ng-content />
      } @else if (notFound() && read().error()?.status === 404) {
        <pn-empty-state icon="user" [title]="t(notFound() + '.title')">
          {{ t(notFound() + '.body') }}
          <button pnButton pnAction variant="tinted" type="button" (click)="back.emit()">
            {{ t('common.back') }}
          </button>
        </pn-empty-state>
      } @else if (read().error(); as error) {
        <ft-load-problem
          offlineText="admin.offline"
          [error]="error"
          (retry)="read().retry()"
          (back)="back.emit()"
        />
      } @else {
        <div [attr.aria-busy]="true">
          @if (read().skeleton()) {
            <pn-skeleton variant="block" [height]="height()" />
          }
        </div>
      }
    </ng-container>
  `,
})
export class AdminState {
  readonly read = input.required<AdminRead<unknown>>();
  /** How high the content will be about, for the skeleton. */
  readonly height = input('240');
  /** For the disabled controls of the page, which the offline line explains (`aria-describedby`). */
  readonly hintId = input<string>();
  /** Key of `title` and `body` for something that does not exist any more, instead of “Not found”. */
  readonly notFound = input<string>();
  readonly back = output();

  protected readonly online = inject(Connectivity).online;
}
