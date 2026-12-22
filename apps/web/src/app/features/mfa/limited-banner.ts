import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  booleanAttribute,
  inject,
  input,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import type { Message } from '../../core/api/error-message';

/**
 * "Too many attempts" of a step that asks for a password or a code (A06, A07, B26, B29, B30, B34,
 * B38, D02): a warning above its fields with the waiting time, `StepErrors.limited()`. It stays in the
 * template without a message too, because only a live region that is there already is read out:
 * Pane announces a warning politely, and the focus moves at the same moment. In a sheet that is
 * scrolled down to its button the banner scrolls into view.
 */
@Component({
  selector: 'ft-mfa-limited',
  imports: [PnBanner, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ft-mfa-limited' },
  template: `
    <ng-container *transloco="let t">
      @let current = message();
      @let title = t('mfa.limited.title');
      @let text = current ? t(current.key, current.params) : '';
      @let hint = recoveryHelps() ? t('mfa.code.recoveryStillWorks') : '';
      <p class="ft-visually-hidden" role="alert">
        {{ current ? title + '. ' + text + ' ' + hint : '' }}
      </p>
      @if (current) {
        <pn-banner tone="warning" [title]="title">{{ text }} {{ hint }}</pn-banner>
      }
    </ng-container>
  `,
})
export class MfaLimitedBanner {
  readonly message = input.required<Message | null>();
  /** A code of the app was asked for: a recovery code may still work. */
  readonly recoveryHelps = input(false, { transform: booleanAttribute });

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    afterRenderEffect(() => {
      if (this.message()) host.querySelector('pn-banner')?.scrollIntoView?.({ block: 'nearest' });
    });
  }
}
