import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import type { PreferencesResponse, PreferencesUpdateRequest } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { type PnAccent, PnAppearanceSettings } from '@manni2805/pane/appearance-settings';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { type PnPalette } from '@manni2805/pane/palette-switch';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { type PnSegmentedOption, PnSegmented } from '@manni2805/pane/segmented';
import { PnToast } from '@manni2805/pane/toast';
import { firstValueFrom } from 'rxjs';
import { APP_VERSION, SOURCE_CODE_URL } from '../../core/about';
import { SessionOverError } from '../../core/api/api-error';
import { SessionService } from '../../core/auth/session.service';
import { Install } from '../../core/install/install';
import { Connectivity } from '../../core/network/connectivity';
import { type ThemeChoice, ThemeService } from '../../core/theme/theme.service';
import { type AppLang, LanguageService } from '../../i18n/language.service';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { InstallOffer } from '../install/install-offer';
import { NotificationBell } from '../notifications/notification-bell';

const LANGUAGE_OPTIONS: PnSegmentedOption[] = [
  { value: 'de', label: 'Deutsch', lang: 'de' },
  { value: 'en', label: 'English', lang: 'en' },
];

/**
 * S16 · Settings: appearance (System / Light / Dark), colours (`pn-appearance-settings`: accent and
 * softer chart colours), language and About. Every section is headed by `pn-section-header`
 * (level 2), so all four look alike; a choice directly under a section header needs no
 * `pn-field-group` (Pane brand book), and the lists carry no header of their own.
 * Every choice applies at once and is saved to the
 * account (`PATCH /api/me/preferences`, E3); offline it applies on this device only, without a
 * deferred write (ADR 0014). The language is the account's: it never replaces the device choice
 * under `fintrack-lang` (owner decision of 2026-12-09). “App” has “Install app” (B28) where
 * the browser can install FinTrack, and leads to the notification settings (S19) and to the banks and
 * their logos (S17).
 */
@Component({
  selector: 'ft-settings-page',
  imports: [
    NotificationBell,
    PageHeader,
    PnAppearanceSettings,
    PnIconGroup,
    PnList,
    PnListRow,
    PnSectionHeader,
    PnSegmented,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header inSidebar [title]="t('nav.settings')" (navigate)="back()">
        <pn-icon-group pnTrailing [label]="t('nav.settings')">
          <ft-notification-bell />
        </pn-icon-group>
      </ft-page-header>
      <div class="ft-page">
        <section>
          <pn-section-header [title]="t('settings.appearance.title')" />
          <pn-segmented
            [label]="t('settings.appearance.title')"
            aria-describedby="ft-settings-appearance-hint"
            [options]="themeOptions()"
            [value]="appearance().theme"
            (valueChange)="setTheme($event)"
          />
          <p id="ft-settings-appearance-hint" class="ft-section-hint t-footnote">
            {{ t('settings.appearance.hint') }}
          </p>
        </section>

        <section>
          <pn-section-header [title]="t('settings.colours')" />
          <pn-appearance-settings
            [apply]="false"
            [accent]="appearance().accent"
            [palette]="appearance().palette"
            (accentChange)="setAccent($event)"
            (paletteChange)="setPalette($event)"
          />
        </section>

        <section>
          <pn-section-header [title]="t('settings.language.title')" />
          <pn-segmented
            [label]="t('settings.language.title')"
            aria-describedby="ft-settings-language-hint"
            [options]="languageOptions"
            [value]="language.lang()"
            (valueChange)="setLanguage($event)"
          />
          <p id="ft-settings-language-hint" class="ft-section-hint t-footnote">
            {{ t('settings.language.footer') }}
          </p>
        </section>

        <section>
          <pn-section-header [title]="t('more.app')" />
          <pn-list>
            @if (installWay()) {
              <pn-list-row
                chevron
                icon="download"
                [title]="t('install.action')"
                [subtitle]="t(onPhone ? 'install.onPhone' : 'install.onComputer')"
                (click)="install()"
              />
            }
            <pn-list-row
              chevron
              icon="bell"
              [title]="t('nav.notifications')"
              (click)="openNotifications()"
            />
            <pn-list-row chevron icon="landmark" [title]="t('banks.title')" (click)="openBanks()" />
          </pn-list>
        </section>

        <section>
          <pn-section-header [title]="t('settings.about.title')" />
          <pn-list>
            <pn-list-row [title]="t('settings.about.version')">
              <span pnValue>{{ version }}</span>
            </pn-list-row>
          </pn-list>
          <ul class="ft-links ft-section-hint t-footnote">
            <li>
              {{ t('settings.about.sourceCodeHint') }}:
              <a [href]="sourceUrl" target="_blank" rel="noopener noreferrer">{{
                t('settings.about.sourceCode')
              }}</a>
            </li>
            <li>
              <a href="/licenses/fintrack.txt" target="_blank">{{
                t('settings.about.fintrack')
              }}</a>
            </li>
            <li>
              <a href="/licenses/3rdpartylicenses.txt" target="_blank">{{
                t('settings.about.thirdParty')
              }}</a>
            </li>
            <li>
              <a href="/licenses/lucide.txt" target="_blank">{{ t('settings.about.icons') }}</a>
            </li>
            <li>
              <a href="/licenses/geist.txt" target="_blank">{{ t('settings.about.typeface') }}</a>
            </li>
          </ul>
        </section>
      </div>
    </ng-container>
  `,
})
export class SettingsPage {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);
  private readonly theme = inject(ThemeService);
  private readonly transloco = inject(TranslocoService);
  private readonly toast = inject(PnToast);
  private readonly router = inject(Router);
  private readonly online = inject(Connectivity).online;
  private readonly installation = inject(Install);
  private readonly installOffer = inject(InstallOffer);
  protected readonly language = inject(LanguageService);
  protected readonly installWay = this.installation.way;
  protected readonly onPhone = this.installation.device.phone;

  protected readonly appearance = this.theme.appearance;
  protected readonly languageOptions = LANGUAGE_OPTIONS;
  protected readonly version = APP_VERSION;
  protected readonly sourceUrl = SOURCE_CODE_URL;

  protected readonly themeOptions = computed<PnSegmentedOption[]>(() => {
    this.language.lang();
    return (['system', 'light', 'dark'] as const).map((value) => ({
      value,
      label: this.transloco.translate(`settings.appearance.${value}`),
    }));
  });

  protected setTheme(value: string | undefined): void {
    if (value !== 'system' && value !== 'light' && value !== 'dark') return;
    this.theme.setTheme(value satisfies ThemeChoice);
    void this.save({ theme: value });
  }

  protected setAccent(accent: PnAccent | undefined): void {
    if (!accent) return;
    this.theme.setAccent(accent);
    void this.save({ accent });
  }

  protected setPalette(palette: PnPalette | undefined): void {
    if (!palette) return;
    this.theme.setPalette(palette);
    void this.save({ palette });
  }

  protected setLanguage(value: string | undefined): void {
    if (value !== 'de' && value !== 'en') return;
    this.language.useAccountLanguage(value satisfies AppLang);
    void this.save({ language: value });
  }

  protected back(): void {
    void this.router.navigateByUrl('/more');
  }

  /** B28. */
  protected install(): void {
    void this.installOffer.open();
  }

  /** S19. */
  protected openNotifications(): void {
    void this.router.navigateByUrl('/settings/notifications');
  }

  /** S17. */
  protected openBanks(): void {
    void this.router.navigateByUrl('/settings/banks');
  }

  /** Saves a choice to the account; offline it stays on this device (ADR 0014). */
  private async save(change: PreferencesUpdateRequest): Promise<void> {
    if (!this.online()) return;
    try {
      const preferences = await firstValueFrom(
        this.http.patch<PreferencesResponse>('/api/me/preferences', change),
      );
      this.session.updatePreferences(preferences);
    } catch (error) {
      if (error instanceof SessionOverError) return;
      this.toast.show(this.transloco.translate('settings.notSaved'), { tone: 'warning' });
    }
  }
}
