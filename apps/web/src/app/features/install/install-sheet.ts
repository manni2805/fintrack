import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { PnSheetRef } from '@manni2805/pane/sheet';
import { SessionService } from '../../core/auth/session.service';
import { Install } from '../../core/install/install';

/**
 * B28 · Install app: what installing brings, and then the dialog of the browser, or on an iPhone or
 * iPad the steps to do it by hand (first, so that a small phone shows them without scrolling).
 * Closes with `true` when nothing is left to offer: the user agreed to the dialog, or has read the
 * steps (iOS does not say whether the app was installed).
 */
@Component({
  selector: 'ft-install-sheet',
  imports: [PnButton, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ft-form" *transloco="let t">
      <p class="t-body">{{ t(phone ? 'install.textPhone' : 'install.textComputer') }}</p>
      @if (steps) {
        <p class="t-headline" id="ft-install-steps">{{ t('install.steps.title') }}</p>
        <ol class="ft-install-list t-body" aria-labelledby="ft-install-steps">
          <li>{{ t('install.steps.share') }}</li>
          <li>{{ t('install.steps.add') }}</li>
          <li>{{ t('install.steps.confirm') }}</li>
        </ol>
      }
      <ul class="ft-install-list t-body">
        <li>{{ t('install.benefit.window') }}</li>
        <li>{{ t(phone ? 'install.benefit.iconPhone' : 'install.benefit.iconComputer') }}</li>
        <li>{{ t('install.benefit.offline') }}</li>
      </ul>
      <div class="pn-sheet-actions">
        @if (steps) {
          <button pnButton variant="filled" size="lg" block (click)="ref.close(true)">
            {{ t('install.gotIt') }}
          </button>
        } @else {
          <button pnButton variant="filled" size="lg" block (click)="install()">
            {{ t('install.action') }}
          </button>
        }
        <button pnButton variant="plain" size="lg" block (click)="ref.close(false)">
          {{ t('common.later') }}
        </button>
      </div>
    </div>
  `,
})
export class InstallSheet {
  private readonly installation = inject(Install);
  protected readonly ref = inject(PnSheetRef<boolean>);
  protected readonly phone = this.installation.device.phone;
  // Fixed while the sheet is open: the prompt is used up with the click.
  protected readonly steps = this.installation.way() === 'steps';
  private asking = false;

  constructor() {
    const subscription = inject(SessionService).ended.subscribe(() => this.ref.close());
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  protected async install(): Promise<void> {
    if (this.asking) return;
    this.asking = true;
    this.ref.close(await this.installation.ask());
  }
}
