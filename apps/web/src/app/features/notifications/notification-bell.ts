import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnIconButton } from '@manni2805/pane/icon-button';
import { PnTooltip } from '@manni2805/pane/tooltip';
import {
  NOTIFICATIONS_URL,
  NotificationsService,
} from '../../core/notifications/notifications.service';
import type { NotificationsPageState } from './notifications-page';

/** From this count on the badge shows “9+” (Pane IconButton). */
const MANY = 10;

/**
 * The bell of the page headers (`_foundations.md` → Navigation): the first icon of the header's
 * `pn-icon-group`, a `plain` `pnIconButton` with the unread count as its badge and in its name
 * (“Notifications, 3 unread”). It opens S18, whose Back leads to the page it was on. The count is
 * `NotificationsService`'s, which reads it when a session starts, after a household switch, when the
 * app returns to the foreground and after S18 changed something.
 */
@Component({
  selector: 'ft-notification-bell',
  imports: [PnIconButton, PnTooltip, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ft-notification-bell' },
  template: `
    <pn-tooltip side="start" [label]="t('nav.notifications')" *transloco="let t">
      <button
        pnIconButton
        variant="plain"
        icon="bell"
        [label]="t('nav.notifications')"
        [badge]="count() || undefined"
        [badgeLabel]="count() ? t('notifications.bellUnread', { count: shown() }) : undefined"
        (click)="open()"
      ></button>
    </pn-tooltip>
  `,
})
export class NotificationBell {
  private readonly router = inject(Router);
  protected readonly count = inject(NotificationsService).unreadCount;
  /** The number the badge shows, which its name repeats (WCAG 2.5.3). */
  protected readonly shown = computed(() => (this.count() >= MANY ? '9+' : this.count()));

  protected open(): void {
    const state: NotificationsPageState = { from: this.router.url };
    void this.router.navigateByUrl(NOTIFICATIONS_URL, { state });
  }
}
