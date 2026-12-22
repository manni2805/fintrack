import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  inject,
  input,
  output,
} from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { PnTextField } from '@manni2805/pane/text-field';
import { PnToast } from '@manni2805/pane/toast';
import { accountHint } from './account-hint';

/**
 * The link of a created or renewed invitation (B20, B21), shown once: only its hash is stored
 * (ADR 0012). A read-only field with the link, "Copy link" (`filled lg block`, toast "Link
 * copied") and "Done" (`plain lg block`); where the link does not let somebody without an account
 * sign up, it says so (`accountHint`). The field takes the focus, because the button that was pressed
 * is gone with the content before. It brings its own `.pn-sheet-actions`, so it replaces the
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
      @if (accountHint(); as hint) {
        <p class="t-footnote ft-muted">{{ t(hint) }}</p>
      }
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
  /** Whether somebody without an account may create one with the link; `null` while unknown. */
  readonly signupAllowed = input.required<boolean | null>();
  /** "Done": the sheet closes. */
  readonly done = output();

  protected readonly accountHint = accountHint(this.signupAllowed);
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    afterNextRender(() => host.querySelector<HTMLElement>('input[name="link"]')?.focus());
  }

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
