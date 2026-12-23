import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  DestroyRef,
  computed,
  inject,
} from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSwitch } from '@manni2805/pane/switch';
import { PnToast } from '@manni2805/pane/toast';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import type { Message } from '../../core/api/error-message';
import { Connectivity } from '../../core/network/connectivity';
import { PushDevice } from '../../core/push/push-device';
import { InstallOffer } from '../install/install-offer';

/** What stands in place of the switch where it could do nothing. */
const BLOCKED = ['denied', 'install', 'unsupported'] as const;
type Blocked = (typeof BLOCKED)[number];
const isBlocked = (state: string): state is Blocked =>
  (BLOCKED as readonly string[]).includes(state);

/**
 * The top of S19 while this FinTrack has Web Push: “Notifications on this device” (ADR 0031). The
 * browser asks for the permission after a tap on the switch only. Where the switch could do nothing
 * the row says so, and a banner below says what helps; an iPhone or iPad gets the way to the Home
 * Screen (B28). Offline the banner of the page is the only one.
 */
@Component({
  selector: 'ft-device-notifications',
  imports: [PnBanner, PnList, PnListRow, PnSwitch, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      class="ft-device-notifications"
      *transloco="let t; prefix: 'notificationSettings.device'"
    >
      <pn-list [attr.aria-busy]="device.busy()">
        <pn-list-row
          class="ft-row-sub-wrap"
          [class.ft-long-value-row]="blocked() !== null"
          [subtitle]="t('subtitle')"
        >
          <span pnTitle class="ft-row-title-wrap">{{ t('title') }}</span>
          @if (blocked(); as state) {
            <span pnValue>{{ t(state + '.value') }}</span>
          } @else if (known()) {
            <pn-switch
              pnTrailing
              [label]="t('title')"
              [checked]="device.on()"
              [disabled]="!online()"
              (checkedChange)="toggle($event)"
            />
          }
        </pn-list-row>
      </pn-list>
      @if (online()) {
        @if (blocked(); as state) {
          <pn-banner
            [tone]="state === 'denied' ? 'warning' : 'info'"
            [title]="t(state + '.title')"
            [action]="
              state === 'install' ? { label: t('install.action'), onClick: install } : undefined
            "
          >
            {{ t(state + '.body') }}
          </pn-banner>
        } @else if (device.state() === 'foreign') {
          <pn-banner tone="warning" [title]="t('foreign.title')">{{ t('foreign.body') }}</pn-banner>
        } @else if (why(); as reason) {
          <pn-banner
            tone="warning"
            [title]="t('unconfirmed.title')"
            [action]="{ label: t('unconfirmed.retry'), onClick: retry }"
          >
            {{ t('unconfirmed.body', { why: reason }) }}
          </pn-banner>
        }
      }
    </section>
  `,
})
export class DeviceNotifications {
  private readonly transloco = inject(TranslocoService);
  private readonly toast = inject(PnToast);
  private readonly focus = inject(PageFocus);
  private readonly installOffer = inject(InstallOffer);
  protected readonly device = inject(PushDevice);
  protected readonly online = inject(Connectivity).online;

  protected readonly known = computed(
    () => this.device.busy() || this.device.state() !== 'checking',
  );
  protected readonly blocked = computed<Blocked | null>(() => {
    const state = this.device.state();
    return !this.device.busy() && isBlocked(state) ? state : null;
  });
  protected readonly why = computed(() => {
    const reason = this.device.unconfirmed();
    return reason && this.say(reason);
  });

  protected readonly install = () => void this.installOffer.open();
  protected readonly retry = () => {
    void this.device.check().then(() => this.focus.keep());
  };

  constructor() {
    const document = inject(DOCUMENT);
    void this.device.check();
    // The user may have changed the permission in the settings of the browser or the device.
    const changed = () => {
      if (document.visibilityState === 'visible') void this.device.check();
    };
    document.addEventListener('visibilitychange', changed);
    let permission: PermissionStatus | undefined;
    let left = false;
    const query = document.defaultView?.navigator.permissions?.query({ name: 'notifications' });
    query?.then(
      (status) => {
        if (left) return;
        permission = status;
        status.addEventListener('change', changed);
      },
      () => undefined,
    );
    inject(DestroyRef).onDestroy(() => {
      left = true;
      document.removeEventListener('visibilitychange', changed);
      permission?.removeEventListener('change', changed);
    });
  }

  protected toggle(on: boolean): void {
    void this.change(on);
  }

  private async change(on: boolean): Promise<void> {
    const reason = await (on ? this.device.turnOn() : this.device.turnOff());
    // The switch may have given way to a hint.
    this.focus.keep();
    if (!reason) return;
    const key = on ? 'notificationSettings.device.notOn' : 'notificationSettings.device.notOff';
    this.toast.show(this.transloco.translate(key, { why: this.say(reason) }), { tone: 'danger' });
  }

  private say({ key, params }: Message): string {
    return this.transloco.translate<string>(key, params);
  }
}
