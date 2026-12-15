import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { type AppLang, LanguageService } from '../../i18n/language.service';

/**
 * The language switch before sign-in (A01, A00; owner decision of 2026-12-08: a globe button, not
 * a `pn-segmented`). A `plain` Pane button with the globe icon that shows the *other* language in
 * its own spelling ("English" / "Deutsch") and carries that language's `lang`, as Pane's brand
 * book asks for a language switch; its visible text is its name. A click switches through
 * `LanguageService`, which sets Transloco, Pane and `<html lang>` together. Settings (S16) uses
 * `pn-segmented` instead.
 */
@Component({
  selector: 'ft-language-switch',
  imports: [PnButton, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      *transloco="let t"
      pnButton
      variant="plain"
      icon="globe"
      [attr.lang]="other()"
      (click)="language.use(other())"
    >
      {{ t('settings.language.switchTo') }}
    </button>
  `,
})
export class LanguageSwitch {
  protected readonly language = inject(LanguageService);
  protected readonly other = computed<AppLang>(() => (this.language.lang() === 'de' ? 'en' : 'de'));
}
