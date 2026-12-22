import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import type { MfaEnrolmentResponse } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnCard } from '@manni2805/pane/card';
import { PnSheetOffline } from '@manni2805/pane/sheet';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { QrCode } from '../../building-blocks/qr-code/qr-code';
import { WideLayout } from '../../core/layout/wide-layout';
import { Connectivity } from '../../core/network/connectivity';
import { MfaCodeField } from './code-field';
import { CopyText } from './copy-text';
import { focusStep } from './focus-step';
import { MfaLimitedBanner } from './limited-banner';
import { StepErrors } from './step-errors';

let nextId = 0;

/**
 * Connecting an authenticator app (A07, B29, replacing it in B30): the key in groups of four with
 * "Copy key", the QR code, the field for the first code and the primary action. Below 840 px the app
 * is usually on the same phone, which cannot scan its own screen: the key comes first and the QR
 * code only on demand; from 840 px the QR code comes first. The parent passes
 * what happens with the code; a thrown `ApiError` is shown here. `ftStepAction` is the place for a
 * second button below the primary action. The key is only an input of
 * this step and gone with it.
 */
@Component({
  selector: 'ft-mfa-authenticator-step',
  imports: [
    MfaCodeField,
    MfaLimitedBanner,
    PnBanner,
    PnButton,
    PnCard,
    PnSheetOffline,
    QrCode,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="ft-form" novalidate (submit)="send($event)" *transloco="let t">
      <p
        #heading
        class="t-headline ft-focus-target"
        role="heading"
        tabindex="-1"
        [attr.aria-level]="level()"
      >
        {{ t('mfa.setUp.scanTitle') }}
      </p>
      <!-- The card and the code field stay in place when the width crosses 840 px, so what was typed
           and the focus stay too; only what stands around the card changes. -->
      @if (wide()) {
        <p class="t-body">{{ t('mfa.setUp.scan') }}</p>
        <ft-qr-code [text]="enrolment().otpauthUri" [label]="t('mfa.setUp.qrLabel')" />
        <p class="t-body">{{ t('mfa.setUp.key') }}</p>
      } @else {
        <p class="t-body">{{ t('mfa.setUp.copyIntro') }}</p>
      }
      <pn-card class="ft-mfa-key-card">
        <p class="t-body ft-mfa-key">
          @for (line of key(); track $index) {
            <span>{{ line }}</span>&ngsp;
          }
        </p>
        <button pnButton variant="tinted" icon="copy" block type="button" (click)="copyKey()">
          {{ t('mfa.setUp.copyKey') }}
        </button>
      </pn-card>
      @if (!wide()) {
        <button
          pnButton
          variant="plain"
          block
          type="button"
          [icon]="qrOpen() ? 'chevron-up' : 'chevron-down'"
          [attr.aria-expanded]="qrOpen()"
          [attr.aria-controls]="qrId"
          (click)="qrOpen.set(!qrOpen())"
        >
          {{ t(qrOpen() ? 'mfa.setUp.hideQr' : 'mfa.setUp.showQr') }}
        </button>
        <div [id]="qrId" [hidden]="!qrOpen()">
          @if (qrOpen()) {
            <ft-qr-code [text]="enrolment().otpauthUri" [label]="t('mfa.setUp.qrLabel')" />
          }
        </div>
      }
      <p class="t-body">{{ t('mfa.setUp.enterCode') }}</p>
      <ft-mfa-limited [message]="errors.limited()" />
      <ft-mfa-code-field [error]="errors.fields()['code']" [(value)]="code" />
      @if (note(); as text) {
        <p class="t-footnote ft-muted">{{ text }}</p>
      }
      <div class="pn-sheet-actions">
        @if (!online()) {
          <p pnSheetOffline [id]="offlineId">{{ t('offline.sheetHint') }}</p>
        }
        @if (errors.form(); as error) {
          <pn-banner tone="danger">{{ t(error.key, error.params) }}</pn-banner>
        }
        <button
          pnButton
          type="submit"
          variant="filled"
          size="lg"
          block
          [loading]="showBusy()"
          [disabled]="busy() || !online()"
          [attr.aria-describedby]="online() ? null : offlineId"
        >
          {{ submitLabel() }}
        </button>
        <ng-content select="[ftStepAction]" />
      </div>
    </form>
  `,
})
export class MfaAuthenticatorStep {
  readonly enrolment = input.required<MfaEnrolmentResponse>();
  readonly submitLabel = input.required<string>();
  /** What happens with the first code; a thrown `ApiError` is shown by this step. */
  readonly confirm = input.required<(code: string) => Promise<void>>();
  /** What else the code does, e.g. signing out other devices. */
  readonly note = input<string>();
  /** Heading level: 3 below the title of a sheet, 2 on a page. */
  readonly level = input(3);

  private readonly copyText = inject(CopyText);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly field = viewChild(MfaCodeField);
  protected readonly online = inject(Connectivity).online;
  protected readonly offlineId = `ft-mfa-authenticator-offline-${++nextId}`;
  protected readonly wide = inject(WideLayout).wide;
  protected readonly qrId = `ft-mfa-authenticator-qr-${nextId}`;
  /** Below 840 px: whether the QR code is shown. */
  protected readonly qrOpen = signal(false);

  /** Groups of four characters, four of them to a line. */
  protected readonly key = computed(() =>
    (this.enrolment().secret.match(/.{1,16}/g) ?? []).map((line) =>
      (line.match(/.{1,4}/g) ?? []).join(' '),
    ),
  );
  protected readonly code = signal('');
  protected readonly errors = new StepErrors(true);
  readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);

  constructor() {
    // The heading, not the field: on a phone the keyboard would cover the key.
    focusStep(() => this.heading()?.nativeElement);
  }

  protected copyKey(): Promise<void> {
    return this.copyText.copy(this.enrolment().secret, 'mfa.setUp.keyCopied');
  }

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online()) return;
    this.errors.clear();
    if (this.errors.codeMissing(this.code())) {
      this.field()?.focus();
      return;
    }
    this.busy.set(true);
    try {
      await this.confirm()(this.code());
    } catch (error) {
      this.errors.show(error);
      this.field()?.focus();
    } finally {
      this.busy.set(false);
    }
  }
}
