import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import type { MfaStatusResponse } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSheetOffline } from '@manni2805/pane/sheet';
import { FormatService } from '../../core/format/format.service';
import { Connectivity } from '../../core/network/connectivity';
import { focusStep } from './focus-step';
import { fewRecoveryCodes } from './recovery-codes-left';

/** What can be done with a second factor that is on (B30). */
export type MfaAction = 'newCodes' | 'replace' | 'turnOff';

let nextId = 0;

/**
 * The first step of B30: since when the second factor is on, how many recovery codes are left, and
 * the actions. "Turn off" is missing where the instance requires a second factor. Offline the state
 * stays readable and the actions are disabled (ADR 0014).
 */
@Component({
  selector: 'ft-mfa-overview-step',
  imports: [PnBanner, PnButton, PnList, PnListRow, PnSheetOffline, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ft-form" *transloco="let t">
      <div #summary class="ft-focus-target" tabindex="-1">
        <pn-list>
          @if (status().enabledAt; as enabledAt) {
            <pn-list-row
              icon="check-circle"
              [title]="t('mfa.manage.since', { date: format.date(enabledAt) })"
            />
          }
          <pn-list-row
            icon="lock"
            [title]="t('mfa.manage.codesLeft', { n: status().recoveryCodesLeft })"
          />
        </pn-list>
      </div>
      @if (fewCodes(status())) {
        <pn-banner tone="warning">
          {{ t('mfa.manage.fewCodes', { n: status().recoveryCodesLeft }) }}
        </pn-banner>
      }
      @if (status().policy === 'required') {
        <p class="t-body">{{ t('mfa.manage.required') }}</p>
      }
      <div class="pn-sheet-actions">
        @if (!online()) {
          <p pnSheetOffline [id]="offlineId">{{ t('offline.sheetHint') }}</p>
        }
        @for (action of actions; track action) {
          @if (action !== 'turnOff' || status().policy !== 'required') {
            <button
              pnButton
              [variant]="action === 'turnOff' ? 'destructive' : 'tinted'"
              size="lg"
              block
              type="button"
              [disabled]="!online()"
              [attr.aria-describedby]="online() ? null : offlineId"
              (click)="chosen.emit(action)"
            >
              {{ t('mfa.manage.' + action) }}
            </button>
          }
        }
      </div>
    </div>
  `,
})
export class MfaOverviewStep {
  readonly status = input.required<MfaStatusResponse>();
  readonly chosen = output<MfaAction>();

  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  protected readonly offlineId = `ft-mfa-overview-offline-${++nextId}`;
  protected readonly actions: readonly MfaAction[] = ['newCodes', 'replace', 'turnOff'];
  protected readonly fewCodes = fewRecoveryCodes;
  private readonly summary = viewChild<ElementRef<HTMLElement>>('summary');

  constructor() {
    focusStep(() => this.summary()?.nativeElement);
  }
}
