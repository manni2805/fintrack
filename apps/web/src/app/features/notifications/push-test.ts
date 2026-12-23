import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ErrorCode, type PushTestResponse } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { PnToast, type PnToastTone } from '@manni2805/pane/toast';
import { firstValueFrom } from 'rxjs';
import { delayedLoading, LOADING_DELAY } from '../../building-blocks/loading-delay/loading-delay';
import { SessionOverError, hasErrorCode } from '../../core/api/api-error';
import { errorMessage } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { Connectivity } from '../../core/network/connectivity';

/** What a toast says about the devices that the push services took the message for. */
function outcome({ devices, accepted }: PushTestResponse): { key: string; tone: PnToastTone } {
  if (devices === 0) return { key: 'none', tone: 'info' };
  if (accepted === 0) return { key: 'failed', tone: 'danger' };
  if (accepted < devices) return { key: 'some', tone: 'warning' };
  return { key: 'all', tone: 'success' };
}

/**
 * “Send test notification” of S19 (ADR 0031): to every device of the user. A toast says how many were
 * reached; the message itself follows from the push service.
 */
@Component({
  selector: 'ft-push-test',
  imports: [PnButton, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      *transloco="let t"
      pnButton
      variant="tinted"
      size="lg"
      block
      [loading]="loading()"
      [disabled]="!online()"
      (click)="send()"
    >
      {{ t('notificationSettings.test.action') }}
    </button>
  `,
})
export class PushTest {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);
  private readonly transloco = inject(TranslocoService);
  private readonly toast = inject(PnToast);
  protected readonly online = inject(Connectivity).online;
  private readonly sending = signal(false);
  protected readonly loading = delayedLoading(this.sending, LOADING_DELAY.button);

  protected async send(): Promise<void> {
    if (this.sending()) return;
    this.sending.set(true);
    try {
      const answer = await firstValueFrom(
        this.http.post<PushTestResponse>('/api/notifications/test', null),
      );
      const { key, tone } = outcome(answer);
      this.say(`notificationSettings.test.${key}`, { ...answer }, tone);
    } catch (error) {
      if (error instanceof SessionOverError) return;
      const { key, params } = errorMessage(error);
      this.say(key, params, 'danger');
      // Without keys this part of the page goes.
      if (hasErrorCode(error, ErrorCode.PUSH_DISABLED)) void this.session.refreshConfig();
    } finally {
      this.sending.set(false);
    }
  }

  private say(key: string, params: Record<string, unknown>, tone: PnToastTone): void {
    this.toast.show(this.transloco.translate<string>(key, params), { tone });
  }
}
