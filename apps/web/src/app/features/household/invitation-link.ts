import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { PnTextField } from '@manni2805/pane/text-field';
import { PnToast } from '@manni2805/pane/toast';

/**
 * The link of a created or renewed invitation (B20, B21), shown once: only its hash is stored
 * (ADR 0012). A read-only field with the link, "Copy link" (`filled lg block`, toast "Link
 * copied") and "Done" (`plain lg block`). It brings its own `.pn-sheet-actions`, so it replaces the
 * whole content of the sheet; its host takes no room of its own (`display: contents`).
 */
@Component({
  selector: 'ft-invitation-link',
  imports: [PnButton, PnTextField, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ft-invitation-link' },
  template: `
    <div class="ft-form" *transloco="let t">
      <p class="t-body">{{ t('household.invite.linkText') }}</p>
      <pn-text-field name="link" readonly [label]="t('household.invite.link')" [value]="link()" />
      <div class="pn-sheet-actions">
        <button pnButton variant="filled" size="lg" block type="button" (click)="copy()">
          {{ t('household.invite.copy') }}
        </button>
        <button pnButton variant="plain" size="lg" block type="button" (click)="done.emit()">
          {{ t('common.done') }}
        </button>
      </div>
    </div>
  `,
})
export class InvitationLink {
  readonly link = input.required<string>();
  /** "Done": the sheet closes. */
  readonly done = output();

  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);

  protected async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.link());
      this.toast.show(this.transloco.translate('household.invite.copied'), { tone: 'success' });
    } catch {
      // No clipboard (e.g. not allowed): the field still shows the link to copy by hand.
      this.toast.show(this.transloco.translate('household.invite.copyFailed'), { tone: 'warning' });
    }
  }
}
