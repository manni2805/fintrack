import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  LOCK_SCREEN_MODES,
  type LockScreenMode,
  NOTIFICATION_LEADS,
  type NotificationLead,
  type NotificationPreferences,
  type PreferencesResponse,
  type PreferencesUpdateRequest,
} from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { type PnRadioOption, PnRadioGroup } from '@manni2805/pane/radio-group';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { type PnSelectOption, PnSelect } from '@manni2805/pane/select';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnSwitch } from '@manni2805/pane/switch';
import { PnToast } from '@manni2805/pane/toast';
import { firstValueFrom } from 'rxjs';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { OfflineBanner } from '../../building-blocks/offline-banner/offline-banner';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { type ApiError, SessionOverError, toApiError } from '../../core/api/api-error';
import { errorMessage } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { Connectivity } from '../../core/network/connectivity';
import { readAgain } from '../../core/network/read-again';
import { LanguageService } from '../../i18n/language.service';
import { DeviceNotifications } from './device-notifications';
import { PushTest } from './push-test';

const PREFERENCES_URL = '/api/me/preferences';

/** The settings S19 shows, and what they are called in the translations. */
type LeadKey = 'rateReminder' | 'goalDue';
type SwitchKey =
  'rateExecuted' | 'goalReached' | 'exemption80' | 'householdActivity' | 'accountAttention';
type Key = LeadKey | SwitchKey;
/** Everything that is saved at once with only its key. */
type SavedKey = Key | 'lockScreen';

/** A switch of S19: its setting and, for a reminder, the row with its lead time below it. */
type SettingRow = { key: LeadKey; lead: true } | { key: SwitchKey; lead: false };

/** The groups of S19 in their order. */
const GROUPS: readonly { title: string; rows: readonly SettingRow[] }[] = [
  {
    title: 'rates',
    rows: [
      { key: 'rateReminder', lead: true },
      { key: 'rateExecuted', lead: false },
    ],
  },
  {
    title: 'goals',
    rows: [
      { key: 'goalDue', lead: true },
      { key: 'goalReached', lead: false },
    ],
  },
  {
    title: 'household',
    rows: [
      { key: 'exemption80', lead: false },
      { key: 'householdActivity', lead: false },
    ],
  },
  { title: 'accounts', rows: [{ key: 'accountAttention', lead: false }] },
];

const isOn = (preferences: NotificationPreferences, key: Key): boolean => {
  const setting = preferences[key];
  return typeof setting === 'boolean' ? setting : setting.on;
};

/**
 * S19 · Notification settings (`/settings/notifications`, from S16): which notifications arrive in
 * the app and how many days ahead a reminder comes. The settings are read fresh from
 * `GET /api/me/preferences`; every switch and lead time is saved at once with `PATCH`, only its key
 * (a lead setting whole, ADR 0026). A failed save turns the switch back and says why; offline the
 * controls are disabled and the banner says why (ADR 0014). The household activity is members joining,
 * leaving, removed, roles and “Can edit”.
 *
 * With Web Push (ADR 0031) this device comes first, and at the end what the lock screen shows and the
 * test notification. Both are for all devices of the user, so they do not depend on this one.
 */
@Component({
  selector: 'ft-notification-settings-page',
  imports: [
    DeviceNotifications,
    LoadProblem,
    OfflineBanner,
    PageHeader,
    PnList,
    PnListRow,
    PnRadioGroup,
    PnSectionHeader,
    PnSelect,
    PnSkeleton,
    PnSwitch,
    PushTest,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header [title]="t('nav.notifications')" (navigate)="back()" />
      <div class="ft-page">
        @if (preferences(); as current) {
          @if (!online()) {
            <ft-offline-banner />
          }
          @if (push()) {
            <ft-device-notifications />
          }
          @for (group of groups; track group.title) {
            @let section = t('notificationSettings.' + group.title);
            <section>
              <pn-section-header [title]="section" />
              <pn-list>
                @for (row of group.rows; track row.key) {
                  @let title = t('notificationSettings.' + row.key);
                  <pn-list-row>
                    <span pnTitle class="ft-row-title-wrap">{{ title }}</span>
                    <pn-switch
                      pnTrailing
                      [label]="t('notificationSettings.label', { section, title })"
                      [checked]="on(current, row.key)"
                      [disabled]="!online()"
                      (checkedChange)="toggle(row.key, $event)"
                    />
                  </pn-list-row>
                  @if (row.lead && on(current, row.key)) {
                    @let remind = t('notificationSettings.remind');
                    <pn-list-row [title]="remind">
                      <pn-select
                        pnTrailing
                        [aria-label]="t('notificationSettings.label', { section, title: remind })"
                        [options]="leadOptions()"
                        [value]="lead(current, row.key)"
                        [disabled]="!online()"
                        (valueChange)="chooseLead(row.key, $event)"
                      />
                    </pn-list-row>
                  }
                }
              </pn-list>
            </section>
          }
          @if (push()) {
            @let lockScreen = t('notificationSettings.lockScreen.title');
            <section>
              <pn-section-header [title]="lockScreen" />
              <pn-radio-group
                [label]="lockScreen"
                [options]="lockScreenOptions()"
                [value]="current.lockScreen"
                [disabled]="!online()"
                (valueChange)="chooseLockScreen($event)"
              />
            </section>
            <ft-push-test />
          }
        } @else if (error(); as problem) {
          <ft-load-problem [error]="problem" (retry)="load()" (back)="back()" />
        } @else {
          <div [attr.aria-busy]="true">
            @if (skeleton()) {
              <pn-skeleton variant="block" height="160" />
            }
          </div>
        }
      </div>
    </ng-container>
  `,
})
export class NotificationSettingsPage {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
  private readonly toast = inject(PnToast);
  private readonly router = inject(Router);
  protected readonly online = inject(Connectivity).online;

  protected readonly groups = GROUPS;
  /** This FinTrack has the keys for Web Push. */
  protected readonly push = computed(() => this.session.config()?.pushEnabled === true);
  protected readonly preferences = signal<NotificationPreferences | null>(null);
  protected readonly error = signal<ApiError | null>(null);
  protected readonly skeleton = delayedLoading(
    computed(() => this.preferences() === null && this.error() === null),
  );
  protected readonly leadOptions = computed<PnSelectOption[]>(() => {
    const lang = this.language.lang();
    return NOTIFICATION_LEADS.map((n) => ({
      value: String(n),
      label: this.transloco.translate<string>('notificationSettings.lead', { n }, lang),
    }));
  });
  protected readonly lockScreenOptions = computed<PnRadioOption[]>(() => {
    const lang = this.language.lang();
    return LOCK_SCREEN_MODES.map((value) => ({
      value,
      label: this.transloco.translate<string>(`notificationSettings.lockScreen.${value}`, {}, lang),
    }));
  });
  /** Counts the changes of each key: a failed save turns back only what nothing changed since. */
  private readonly changes = new Map<SavedKey, number>();

  constructor() {
    readAgain(() => void this.load());
    void this.load();
  }

  protected async load(): Promise<void> {
    this.error.set(null);
    try {
      const answer = await firstValueFrom(this.http.get<PreferencesResponse>(PREFERENCES_URL));
      this.preferences.set(answer.notifications);
    } catch (error) {
      if (error instanceof SessionOverError) return;
      this.error.set(toApiError(error));
    }
  }

  protected on(preferences: NotificationPreferences, key: Key): boolean {
    return isOn(preferences, key);
  }

  protected lead(preferences: NotificationPreferences, key: LeadKey): string {
    return String(preferences[key].lead);
  }

  protected toggle(key: Key, on: boolean): void {
    const current = this.preferences();
    if (!current) return;
    const setting = current[key];
    const value = typeof setting === 'boolean' ? on : { ...setting, on };
    void this.save(key, value);
  }

  protected chooseLead(key: LeadKey, value: string | undefined): void {
    const lead = Number(value) as NotificationLead;
    const current = this.preferences();
    if (!current || !NOTIFICATION_LEADS.includes(lead) || current[key].lead === lead) return;
    void this.save(key, { ...current[key], lead });
  }

  protected chooseLockScreen(value: string | undefined): void {
    const mode = LOCK_SCREEN_MODES.find((known): known is LockScreenMode => known === value);
    if (mode && mode !== this.preferences()?.lockScreen) void this.save('lockScreen', mode);
  }

  protected back(): void {
    void this.router.navigateByUrl('/settings');
  }

  /** Shows the change at once and saves only this key; a failure turns it back and says why. */
  private async save<K extends SavedKey>(key: K, value: NotificationPreferences[K]): Promise<void> {
    const before = this.preferences();
    if (!before) return;
    const change = (this.changes.get(key) ?? 0) + 1;
    this.changes.set(key, change);
    this.preferences.set({ ...before, [key]: value });
    const body: PreferencesUpdateRequest = { notifications: { [key]: value } };
    try {
      const answer = await firstValueFrom(
        this.http.patch<PreferencesResponse>(PREFERENCES_URL, body),
      );
      this.session.updatePreferences(answer);
      if (this.changes.get(key) === change) {
        this.preferences.update((now) => now && { ...now, [key]: answer.notifications[key] });
      }
    } catch (error) {
      if (this.changes.get(key) === change) {
        this.preferences.update((now) => now && { ...now, [key]: before[key] });
      }
      if (error instanceof SessionOverError) return;
      const message = errorMessage(error);
      const why = this.transloco.translate<string>(message.key, message.params);
      this.toast.show(this.transloco.translate('notificationSettings.notSaved', { why }), {
        tone: 'danger',
      });
    }
  }
}
