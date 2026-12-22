import { DOCUMENT } from '@angular/common';
import { Injectable, Injector, afterNextRender, inject } from '@angular/core';
import { Router } from '@angular/router';
import type { NotificationInfo } from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { PnToast } from '@manni2805/pane/toast';
import { PageFocus, isFocusLost } from '../../building-blocks/page-focus/page-focus';
import { SessionOverError } from '../../core/api/api-error';
import { HOME_URL } from '../../core/auth/session.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { NotificationsService } from '../../core/notifications/notifications.service';
import { AdminLink } from '../admin/admin-link';
import { ExemptionLink } from '../exemption/exemption-link';
import { HouseholdActions } from '../household/household-actions';
import { NotificationHistory } from './notification-history';

/** What the administrator did with the access of the user, who can look at it on S15. */
const ABOUT_ACCESS = new Set<unknown>(['passwordLinkCreated', 'secondFactorReset']);

/** The notification that was opened from S18, and how far the list was scrolled then. */
interface Opened {
  id: string;
  scrollY: number;
}

/**
 * The way from a row of S18 to what the notification is about, and back (`_foundations.md`):
 * `goalId` → S03, `accountId` → S07, `orderId` → S10, a member or no target → S13. Back on S03, S07 and
 * S10 leads to S18 again, where the row that was opened gets the focus.
 *
 * Online the notification is marked as read first; a 404 means it is gone for the user (deleted with
 * its goal or account, its household left, its area no longer shared), which a toast says while S18
 * stays. A target in a household that is not active switches the household first (B17, which says
 * itself why it failed). Offline nothing is marked; a target in the active household opens as any
 * page does offline, one in another household is “Not available offline”, as switching clears the
 * cache (ADR 0014). One of the administration belongs to no household: what was done with the account
 * opens the profile (S15), where password, second factor and devices are; whoever got the role of the
 * administrator goes to S30. That the role was lost leads nowhere, as an event this app does not know.
 */
@Injectable({ providedIn: 'root' })
export class NotificationLink {
  private readonly service = inject(NotificationsService);
  private readonly households = inject(HouseholdsService);
  private readonly actions = inject(HouseholdActions);
  private readonly online = inject(Connectivity).online;
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);
  private readonly exemption = inject(ExemptionLink);
  private readonly admin = inject(AdminLink);
  private readonly history = inject(NotificationHistory);
  private readonly focus = inject(PageFocus);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private opened: Opened | null = null;
  private opening = false;

  /** Whether a tap leads to another page, and does not only mark the notification as read. */
  leads({ kind, params }: NotificationInfo): boolean {
    return kind !== 'admin' || params.event === 'roleReceived' || ABOUT_ACCESS.has(params.event);
  }

  /** Opens the target of a notification; a second tap while the first is on its way does nothing. */
  async open(notification: NotificationInfo): Promise<void> {
    if (this.opening) return;
    this.opening = true;
    try {
      await this.go(notification);
    } finally {
      this.opening = false;
    }
  }

  /**
   * After S18 rendered its list: back from a target, the row that was opened gets the focus again,
   * where it was; once. A row that is gone leaves the focus to the title.
   */
  placeFocus(page: HTMLElement): void {
    const opened = this.opened;
    this.opened = null;
    afterNextRender(
      () => {
        if (opened)
          this.document.defaultView?.scrollTo({ top: opened.scrollY, behavior: 'instant' });
        if (!isFocusLost(this.document)) return;
        const row = opened
          ? page.querySelector<HTMLElement>(`[data-id="${CSS.escape(opened.id)}"] button.pn-row`)
          : null;
        if (row) row.focus();
        else this.focus.keep();
      },
      { injector: this.injector },
    );
  }

  /**
   * Back from S18 to the page it was opened from, or to the start page after a direct visit; the bell
   * there gets the focus again.
   */
  async leave(): Promise<void> {
    await this.history.leave(HOME_URL);
    afterNextRender(
      () => {
        if (!isFocusLost(this.document)) return;
        const bell = this.document.querySelector<HTMLElement>('ft-notification-bell button');
        if (bell) bell.focus();
        else this.focus.keep();
      },
      { injector: this.injector },
    );
  }

  private async go(notification: NotificationInfo): Promise<void> {
    const { id, householdId } = notification;
    const elsewhere = householdId !== this.households.activeId();
    if (!this.online()) {
      if (householdId === null) return this.navigateAccount(notification);
      if (!elsewhere) return this.navigate(notification);
      this.warn('offline.notAvailable.title');
      return;
    }
    try {
      if ((await this.service.markRead(id)) === 'gone') {
        this.warn('notifications.gone');
        this.focus.keep();
        return;
      }
    } catch (error) {
      if (error instanceof SessionOverError) return;
      // Not marked as read; the way to the target still works, and the row stays “New”.
    }
    if (householdId === null) return this.navigateAccount(notification);
    if (elsewhere) {
      await this.actions.switchTo(householdId);
      if (this.households.activeId() !== householdId) return;
    }
    await this.navigate(notification);
  }

  private async navigateAccount({ kind, params }: NotificationInfo): Promise<void> {
    if (kind !== 'admin') return;
    if (params.event === 'roleReceived') await this.admin.open();
    else if (ABOUT_ACCESS.has(params.event)) await this.router.navigateByUrl('/profile');
  }

  private async navigate({ id, target }: NotificationInfo): Promise<void> {
    this.opened = { id, scrollY: this.document.defaultView?.scrollY ?? 0 };
    if (target.goalId) {
      await this.history.openGoal(target.goalId);
    } else if (target.accountId) {
      await this.history.openAccount(target.accountId);
    } else if (target.orderId) {
      await this.exemption.openOrder(target.orderId);
    } else {
      await this.router.navigateByUrl('/household');
    }
  }

  private warn(key: string): void {
    this.toast.show(this.transloco.translate(key), { tone: 'warning' });
  }
}
