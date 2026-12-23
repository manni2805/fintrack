import { HttpClient } from '@angular/common/http';
import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import type { MeUser, ProfileUpdateRequest, SessionInfo } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSheet } from '@manni2805/pane/sheet';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnTextField } from '@manni2805/pane/text-field';
import { PnToast } from '@manni2805/pane/toast';
import { firstValueFrom } from 'rxjs';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { OfflineBanner } from '../../building-blocks/offline-banner/offline-banner';
import { isFocusLost } from '../../building-blocks/page-focus/page-focus';
import { SessionOverError } from '../../core/api/api-error';
import { type Message, errorMessage, fieldMessages } from '../../core/api/error-message';
import { ReloginService } from '../../core/auth/relogin.service';
import { SessionService } from '../../core/auth/session.service';
import { FormatService } from '../../core/format/format.service';
import { Connectivity } from '../../core/network/connectivity';
import { readAgain } from '../../core/network/read-again';
import type { AsksBeforeLeaving } from '../../core/routing/may-leave.guard';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { NotificationBell } from '../notifications/notification-bell';
import { type DeleteAccountData, DeleteAccountSheet } from './delete-account-sheet';
import { describeDevice } from './device';
import { DiscardNameDialog } from './discard-name-dialog';
import { SecuritySection } from './security-section';

/** How long leaving the page waits for a name that is being saved, before it asks. Tests shorten it. */
export const SAVE_WAIT = {
  get ms(): number {
    return 2000;
  },
};

interface SessionRow {
  id: string;
  current: boolean;
  device: Message;
  lastUsed: Message;
}

/**
 * S15 · Profile: the display name (`PATCH /api/me`; the e-mail is shown read-only until e-mail
 * change exists), "Security" (password and second factor) and the active sessions (the current one first, "Sign out"
 * for each other one and "Sign out everywhere else"), "Sign out" (D01) and "Delete user account" (B26).
 * Username, photo and passkeys come with later slices. Offline (read-only, ADR 0014) the
 * changes are disabled with the offline note; "Sign out" still ends the session on this device.
 * Leaving the page asks before a changed name is lost.
 */
@Component({
  selector: 'ft-profile-page',
  imports: [
    DiscardNameDialog,
    NotificationBell,
    OfflineBanner,
    PageHeader,
    PnBanner,
    PnButton,
    PnIconGroup,
    PnList,
    PnListRow,
    PnSkeleton,
    PnTextField,
    SecuritySection,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header
        inSidebar
        [title]="t('nav.profile')"
        [unsaved]="typed()"
        (navigate)="go('/more')"
      >
        <pn-icon-group pnTrailing [label]="t('nav.profile')">
          <ft-notification-bell />
        </pn-icon-group>
      </ft-page-header>
      <div class="ft-page">
        @if (!online()) {
          <ft-offline-banner />
        }
        <form class="ft-form" novalidate (submit)="saveName($event)">
          @let nameError = errors()['name'];
          <pn-text-field
            #nameField
            name="name"
            icon="user"
            autocomplete="name"
            [label]="t('auth.field.name')"
            [error]="nameError ? t(nameError.key, nameError.params) : undefined"
            [(value)]="name"
          />
          <pn-text-field
            name="email"
            icon="mail"
            type="email"
            readonly
            [label]="t('auth.field.email')"
            [hint]="t('profile.emailHint')"
            [value]="email()"
          />
          @if (formError(); as error) {
            <pn-banner tone="danger" [title]="t('error.notSaved.title')">
              {{ t(error.key, error.params) }}
            </pn-banner>
          }
          <button
            pnButton
            type="submit"
            variant="filled"
            [loading]="showSaving()"
            [disabled]="!changed() || saving() || !online()"
          >
            {{ t('common.saveChanges') }}
          </button>
        </form>

        <ft-security-section (changed)="refreshSessions()" />

        <pn-list
          class="ft-sessions"
          [header]="t('profile.sessions')"
          [footer]="t('profile.sessionsFooter')"
        >
          @if (sessionsError(); as error) {
            <pn-banner tone="danger" [action]="{ label: t('common.retry'), onClick: reload }">
              {{ t(error.key, error.params) }}
            </pn-banner>
          } @else if (rows() === null) {
            <div [attr.aria-busy]="true">
              @if (sessionsLoading()) {
                <pn-skeleton variant="block" height="56" />
              }
            </div>
          } @else {
            @for (row of rows(); track row.id) {
              <pn-list-row
                icon="globe"
                [subtitle]="
                  row.current ? t('profile.thisDevice') : t(row.lastUsed.key, row.lastUsed.params)
                "
              >
                <span pnTitle class="ft-row-title-wrap">{{
                  t(row.device.key, row.device.params)
                }}</span>
                @if (!row.current) {
                  <button
                    pnButton
                    pnTrailing
                    variant="plain"
                    size="sm"
                    [disabled]="!online()"
                    [attr.aria-label]="
                      t('profile.endSessionLabel', {
                        device: t(row.device.key, row.device.params),
                        when: row.lastUsed.params['when'],
                      })
                    "
                    (click)="end(row.id)"
                  >
                    {{ t('profile.endSession') }}
                  </button>
                }
              </pn-list-row>
            }
          }
        </pn-list>
        @if (hasOthers()) {
          <button
            pnButton
            variant="plain"
            size="lg"
            block
            [disabled]="!online()"
            (click)="endOthers()"
          >
            {{ t('profile.endOthers') }}
          </button>
        }

        <button pnButton variant="destructive" size="lg" block icon="logout" (click)="signOut()">
          {{ t('auth.signOut') }}
        </button>
        <div>
          <button
            pnButton
            variant="destructive"
            size="lg"
            block
            icon="trash"
            aria-describedby="ft-delete-account-hint"
            (click)="deleteAccount()"
          >
            {{ t('profile.deletion.title') }}
          </button>
          <p id="ft-delete-account-hint" class="ft-section-hint t-footnote">
            {{ t('profile.deletion.hint') }}
          </p>
        </div>
      </div>
      <ft-discard-name-dialog />
    </ng-container>
  `,
})
export class ProfilePage implements AsksBeforeLeaving {
  private readonly http = inject(HttpClient);
  private readonly document = inject(DOCUMENT);
  private readonly session = inject(SessionService);
  private readonly relogin = inject(ReloginService);
  private readonly router = inject(Router);
  private readonly dialog = inject(PnDialog);
  private readonly sheet = inject(PnSheet);
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);
  private readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;

  private readonly security = viewChild(SecuritySection);
  private readonly nameField = viewChild<PnTextField>('nameField');
  private readonly question = viewChild(DiscardNameDialog);
  /** The name on this page is theirs. */
  private readonly userId = this.session.user()?.id;

  protected readonly email = computed(() => this.session.user()?.email ?? '');
  protected readonly name = signal(this.session.user()?.name ?? '');
  protected readonly typed = computed(() => this.name() !== (this.session.user()?.name ?? ''));
  protected readonly changed = computed(() => this.name().trim() !== '' && this.typed());
  private readonly focusError = errorFocus();
  protected readonly errors = signal<Record<string, Message>>({});
  protected readonly formError = signal<Message | null>(null);
  protected readonly saving = signal(false);
  /** The save that runs, settled once it has an answer. */
  private saved: Promise<void> = Promise.resolve();
  /** Confirmed in D01, and not failed. */
  private signingOut = false;
  protected readonly showSaving = delayedLoading(this.saving, LOADING_DELAY.button);

  private readonly sessions = signal<SessionInfo[] | null>(null);
  protected readonly sessionsError = signal<Message | null>(null);
  protected readonly sessionsLoading = delayedLoading(computed(() => this.sessions() === null));
  protected readonly rows = computed(() => {
    const list = this.sessions();
    if (list === null) return null;
    // The API sends the current session first; keep it there whatever the order.
    return [...list]
      .sort(
        (a, b) => Number(b.current) - Number(a.current) || b.lastSeenAt.localeCompare(a.lastSeenAt),
      )
      .map((info) => this.row(info));
  });
  protected readonly hasOthers = computed(() => (this.sessions() ?? []).some((s) => !s.current));

  constructor() {
    readAgain(() => this.refreshSessions());
    void this.load();
  }

  /** One question at most: who leaves without the recovery codes is not asked about the name as well. */
  async mayLeave(): Promise<boolean> {
    const security = this.security();
    const askedForCodes = (await security?.holdsCodes()) ?? false;
    if (!((await security?.mayLeave()) ?? true)) return false;
    if (!askedForCodes && !(await this.mayLoseName())) return false;
    // Discarded. The way may lead on from the next page, and then the router asks here once more.
    if (this.losesName()) this.name.set(this.session.user()?.name ?? '');
    return true;
  }

  private async mayLoseName(): Promise<boolean> {
    if (this.saving() && !this.relogin.open()) {
      const waited = new Promise<void>((resolve) => setTimeout(resolve, SAVE_WAIT.ms));
      await Promise.race([this.saved, waited]);
    }
    if (!this.losesName()) return true;
    // D02 is about the same input: it keeps it, or discards it and leaves.
    if (this.relogin.open()) return false;
    // The dialog gives the focus back to where it was.
    if (isFocusLost(this.document)) this.nameField()?.focus();
    return this.question()?.ask() ?? true;
  }

  /** Whether the user would miss the name: not if only spaces were added, and not after their session. */
  private losesName(): boolean {
    const user = this.session.user();
    if (this.signingOut || user?.id !== this.userId) return false;
    return this.name().trim() !== user?.name.trim();
  }

  /** The other devices may be signed out now; the list stays until the answer is here. */
  protected refreshSessions(): void {
    this.sessionsError.set(null);
    void this.load();
  }

  protected readonly reload = (): void => {
    this.sessionsError.set(null);
    this.sessions.set(null);
    void this.load();
  };

  protected saveName(event: Event): void {
    event.preventDefault();
    if (!this.changed() || this.saving()) return;
    this.saved = this.save();
  }

  private async save(): Promise<void> {
    this.saving.set(true);
    this.errors.set({});
    this.formError.set(null);
    try {
      const body: ProfileUpdateRequest = { name: this.name().trim() };
      const user = await firstValueFrom(this.http.patch<MeUser>('/api/me', body));
      this.session.updateUser(user);
      this.name.set(user.name);
      // Asked while the answer was on its way: nothing is lost any more.
      if (this.question()?.open()) this.question()?.answer(true);
      this.toast.show(this.transloco.translate('profile.saved'), { tone: 'success' });
    } catch (error) {
      const fields = fieldMessages(error);
      if (Object.keys(fields).length > 0) this.errors.set(fields);
      else this.formError.set(errorMessage(error));
      if (!this.question()?.open()) this.focusError();
    } finally {
      this.saving.set(false);
    }
  }

  protected async end(publicId: string): Promise<void> {
    try {
      await firstValueFrom(this.http.delete<null>(`/api/me/sessions/${publicId}`));
      this.sessions.update((list) => list && list.filter((s) => s.publicId !== publicId));
      this.toast.show(this.transloco.translate('profile.endedOne'), { tone: 'success' });
    } catch (error) {
      this.showError(error);
    }
  }

  protected async endOthers(): Promise<void> {
    try {
      await firstValueFrom(this.http.delete<null>('/api/me/sessions'));
      this.sessions.update((list) => list && list.filter((s) => s.current));
      this.toast.show(this.transloco.translate('profile.endedOthers'), { tone: 'success' });
    } catch (error) {
      this.showError(error);
    }
  }

  /** D01: confirm, sign out, say so, open the welcome page. */
  protected async signOut(): Promise<void> {
    const t = (key: string) => this.transloco.translate(key);
    const confirmed = await this.dialog.confirm({
      title: t('auth.signOutDialog.title'),
      text: t(this.online() ? 'auth.signOutDialog.body' : 'auth.signOutDialog.offline'),
      confirmLabel: t('auth.signOut'),
      cancelLabel: t('common.cancel'),
      kind: 'destructive',
    });
    if (!confirmed) return;
    this.signingOut = true;
    try {
      await this.session.signOut();
      this.toast.show(t('auth.signedOut'), { tone: 'success' });
      await this.router.navigateByUrl('/welcome');
    } catch (error) {
      this.signingOut = false;
      this.showError(error);
    }
  }

  protected deleteAccount(): void {
    const data: DeleteAccountData = { needsCode: this.security()?.mfaEnabled() ?? false };
    const title = this.transloco.translate('profile.deletion.title');
    this.sheet.open(DeleteAccountSheet, data, { title });
  }

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }

  private async load(): Promise<void> {
    try {
      this.sessions.set(await firstValueFrom(this.http.get<SessionInfo[]>('/api/me/sessions')));
    } catch (error) {
      this.sessionsError.set(errorMessage(error));
    }
  }

  private row(info: SessionInfo): SessionRow {
    const device = describeDevice(info.userAgent);
    return {
      id: info.publicId,
      current: info.current,
      device: device
        ? { key: 'profile.device', params: { browser: device.browser, os: device.os } }
        : { key: 'profile.unknownDevice', params: {} },
      lastUsed: {
        key: 'profile.lastUsed',
        params: { when: this.format.relativeDayInSentence(info.lastSeenAt) },
      },
    };
  }

  private showError(error: unknown): void {
    if (error instanceof SessionOverError) return;
    const message = errorMessage(error);
    this.toast.show(this.transloco.translate(message.key, message.params), { tone: 'danger' });
  }
}
