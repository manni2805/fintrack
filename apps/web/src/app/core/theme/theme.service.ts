import {
  DOCUMENT,
  DestroyRef,
  type EnvironmentProviders,
  Injectable,
  InjectionToken,
  computed,
  inject,
  makeEnvironmentProviders,
  provideAppInitializer,
  signal,
} from '@angular/core';
import type { PnAccent } from '@manni2805/pane/appearance-settings';
import type { PnPalette } from '@manni2805/pane/palette-switch';

/** The theme a user chooses; `system` follows the operating system. */
export type ThemeChoice = 'system' | 'light' | 'dark';

/** Theme, accent and chart palette: an account setting, cached on the device (E3, ADR 0003). */
export interface Appearance {
  theme: ThemeChoice;
  accent: PnAccent;
  palette: PnPalette;
}

export const DEFAULT_APPEARANCE: Readonly<Appearance> = {
  theme: 'system',
  accent: 'petrol',
  palette: 'standard',
};

/** `localStorage` key of the device cache (ADR 0003); not personal data. */
export const APPEARANCE_STORAGE_KEY = 'fintrack-appearance';

/**
 * Pane's page background `--bg`, for `<meta name="theme-color">`: a browser paints the bar around the
 * page with it. Not read from the stylesheet, which may still be loading when the app starts; a test
 * compares them. The inline script of `index.html` has the same values.
 */
const BACKGROUND = { light: '#eef1f4', dark: '#0b0d10' } as const;

const THEMES: readonly ThemeChoice[] = ['system', 'light', 'dark'];
const ACCENTS: readonly PnAccent[] = ['petrol', 'blue', 'violet', 'berry'];
const PALETTES: readonly PnPalette[] = ['standard', 'soft'];

/** The part of a `MediaQueryList` the service needs. */
export interface ColorSchemeQuery {
  readonly matches: boolean;
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
}

/** `(prefers-color-scheme: dark)`, or `undefined` where the browser cannot tell. */
export const COLOR_SCHEME_QUERY = new InjectionToken<ColorSchemeQuery | undefined>(
  'COLOR_SCHEME_QUERY',
  {
    providedIn: 'root',
    factory: () => inject(DOCUMENT).defaultView?.matchMedia?.('(prefers-color-scheme: dark)'),
  },
);

/** The device storage for the cache, or `undefined` where the browser blocks it. */
export const APPEARANCE_STORAGE = new InjectionToken<Storage | undefined>('APPEARANCE_STORAGE', {
  providedIn: 'root',
  factory: () => {
    try {
      return inject(DOCUMENT).defaultView?.localStorage;
    } catch {
      return undefined;
    }
  },
});

/**
 * Applies theme, accent and chart palette through Pane's attributes on `<html>`: `data-theme`
 * (`light` / `dark`; Pane has no `prefers-color-scheme` rule, so this service resolves `system`),
 * `data-accent` (absent for petrol) and `data-palette` (absent for the standard palette) – the same
 * attributes `pn-appearance-settings` writes. The bar around the page gets the background of the theme.
 *
 * The choice is cached on the device so the first render already uses it (`provideAppearance()`).
 *
 * When a session starts `SessionService` applies the account setting (`useAccountAppearance()`);
 * the same user signing in again in D02 keeps what the screen shows (E5). S16 saves a
 * choice with `PATCH /api/me/preferences` while online (offline: device only, no deferred write –
 * ADR 0014).
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly root = this.document.documentElement;
  private readonly storage = inject(APPEARANCE_STORAGE);
  private readonly colorScheme = inject(COLOR_SCHEME_QUERY);
  private readonly systemDark = signal(this.colorScheme?.matches ?? false);
  private readonly state = signal<Appearance>({ ...DEFAULT_APPEARANCE });
  private following = false;

  /** The chosen appearance. */
  readonly appearance = this.state.asReadonly();

  /** The theme in effect: the choice, or the system setting for `system`. */
  readonly theme = computed<'light' | 'dark'>(() => {
    const choice = this.state().theme;
    if (choice !== 'system') return choice;
    return this.systemDark() ? 'dark' : 'light';
  });

  private readonly onSystemChange = () => {
    this.systemDark.set(this.colorScheme?.matches ?? false);
    this.apply();
  };

  constructor() {
    inject(DestroyRef).onDestroy(() =>
      this.colorScheme?.removeEventListener('change', this.onSystemChange),
    );
  }

  /** Starts with the cached choice (or the defaults) and follows the system setting. */
  init(): void {
    this.state.set(sanitize(this.read()));
    if (!this.following) {
      this.colorScheme?.addEventListener('change', this.onSystemChange);
      this.following = true;
    }
    this.systemDark.set(this.colorScheme?.matches ?? false);
    this.apply();
  }

  /** The user's choice of theme on this device. */
  setTheme(theme: ThemeChoice): void {
    this.update({ theme });
  }

  /** The user's choice of accent on this device. */
  setAccent(accent: PnAccent): void {
    this.update({ accent });
  }

  /** The user's choice of chart palette on this device. */
  setPalette(palette: PnPalette): void {
    this.update({ palette });
  }

  /**
   * The account setting from the server (`user_preferences`). It wins over the device and
   * replaces the cache, also when another user signs in on this device. Unknown values become the
   * defaults.
   */
  useAccountAppearance(appearance: Partial<Record<keyof Appearance, string>>): void {
    this.state.set(sanitize(appearance));
    this.save();
    this.apply();
  }

  private update(change: Partial<Appearance>): void {
    this.state.update((current) => sanitize({ ...current, ...change }));
    this.save();
    this.apply();
  }

  private apply(): void {
    const { accent, palette } = this.state();
    this.root.setAttribute('data-theme', this.theme());
    this.document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', BACKGROUND[this.theme()]);
    this.setOrRemove('data-accent', accent === 'petrol' ? null : accent);
    this.setOrRemove('data-palette', palette === 'standard' ? null : palette);
  }

  private setOrRemove(name: string, value: string | null): void {
    if (value === null) this.root.removeAttribute(name);
    else this.root.setAttribute(name, value);
  }

  private read(): unknown {
    try {
      const raw = this.storage?.getItem(APPEARANCE_STORAGE_KEY);
      return raw ? JSON.parse(raw) : undefined;
    } catch {
      return undefined;
    }
  }

  private save(): void {
    try {
      this.storage?.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(this.state()));
    } catch {
      // Storage full or blocked: the choice still applies for this visit.
    }
  }
}

/** Keeps known values and replaces everything else with the defaults. */
function sanitize(value: unknown): Appearance {
  const record: Record<string, unknown> =
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const pick = <T extends string>(allowed: readonly T[], field: unknown, fallback: T): T =>
    allowed.find((option) => option === field) ?? fallback;
  return {
    theme: pick(THEMES, record['theme'], DEFAULT_APPEARANCE.theme),
    accent: pick(ACCENTS, record['accent'], DEFAULT_APPEARANCE.accent),
    palette: pick(PALETTES, record['palette'], DEFAULT_APPEARANCE.palette),
  };
}

/**
 * Applies the cached appearance in an app initializer, before the first component renders, and
 * keeps `system` in sync with the operating system. List it first in `app.config.ts`.
 */
export function provideAppearance(): EnvironmentProviders {
  return makeEnvironmentProviders([provideAppInitializer(() => inject(ThemeService).init())]);
}
