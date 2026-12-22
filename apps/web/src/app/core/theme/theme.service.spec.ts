import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  APPEARANCE_STORAGE,
  APPEARANCE_STORAGE_KEY,
  type Appearance,
  COLOR_SCHEME_QUERY,
  type ColorSchemeQuery,
  DEFAULT_APPEARANCE,
  provideAppearance,
  ThemeService,
} from './theme.service';

/** A stand-in for `matchMedia('(prefers-color-scheme: dark)')` that the test can flip. */
class FakeColorScheme implements ColorSchemeQuery {
  private readonly listeners = new Set<() => void>();

  constructor(public matches: boolean) {}

  addEventListener(_type: 'change', listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'change', listener: () => void): void {
    this.listeners.delete(listener);
  }

  /** The operating system switches between light and dark. */
  flip(dark: boolean): void {
    this.matches = dark;
    for (const listener of this.listeners) listener();
  }

  get listenerCount(): number {
    return this.listeners.size;
  }
}

const root = document.documentElement;
const attributes = () => ({
  theme: root.getAttribute('data-theme'),
  accent: root.getAttribute('data-accent'),
  palette: root.getAttribute('data-palette'),
});
const cached = () => JSON.parse(localStorage.getItem(APPEARANCE_STORAGE_KEY) ?? 'null') as unknown;
const cache = (value: unknown) =>
  localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(value));

describe('ThemeService', () => {
  let system: FakeColorScheme;

  const setup = (options: { systemDark?: boolean; storage?: Storage | undefined } = {}) => {
    system = new FakeColorScheme(options.systemDark ?? false);
    TestBed.configureTestingModule({
      providers: [
        { provide: COLOR_SCHEME_QUERY, useValue: system },
        ...('storage' in options
          ? [{ provide: APPEARANCE_STORAGE, useValue: options.storage }]
          : []),
      ],
    });
    return TestBed.inject(ThemeService);
  };

  afterEach(() => {
    localStorage.clear();
    for (const name of ['data-theme', 'data-accent', 'data-palette']) root.removeAttribute(name);
  });

  it('defaults to system theme, petrol and the standard palette (E3)', () => {
    expect(DEFAULT_APPEARANCE).toEqual({ theme: 'system', accent: 'petrol', palette: 'standard' });
  });

  describe('start without a cached choice', () => {
    it('follows a light system', () => {
      const theme = setup({ systemDark: false });
      theme.init();
      expect(theme.appearance()).toEqual(DEFAULT_APPEARANCE);
      expect(theme.theme()).toBe('light');
      expect(attributes()).toEqual({ theme: 'light', accent: null, palette: null });
    });

    it('follows a dark system', () => {
      const theme = setup({ systemDark: true });
      theme.init();
      expect(theme.theme()).toBe('dark');
      expect(attributes()).toEqual({ theme: 'dark', accent: null, palette: null });
    });

    it('is light when the browser cannot report the system setting', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: COLOR_SCHEME_QUERY, useValue: undefined }],
      });
      const theme = TestBed.inject(ThemeService);
      theme.init();
      expect(attributes().theme).toBe('light');
    });

    it('writes nothing to the device', () => {
      setup().init();
      expect(cached()).toBeNull();
    });
  });

  describe('start with a cached choice (first paint)', () => {
    it.each<[Appearance, ReturnType<typeof attributes>]>([
      [
        { theme: 'dark', accent: 'blue', palette: 'soft' },
        { theme: 'dark', accent: 'blue', palette: 'soft' },
      ],
      [
        { theme: 'light', accent: 'berry', palette: 'standard' },
        { theme: 'light', accent: 'berry', palette: null },
      ],
      [
        { theme: 'system', accent: 'violet', palette: 'soft' },
        { theme: 'light', accent: 'violet', palette: 'soft' },
      ],
      [
        { theme: 'light', accent: 'petrol', palette: 'standard' },
        { theme: 'light', accent: null, palette: null },
      ],
    ])('applies %j', (choice, expected) => {
      cache(choice);
      const theme = setup({ systemDark: false });
      theme.init();
      expect(theme.appearance()).toEqual(choice);
      expect(attributes()).toEqual(expected);
    });

    it('a fixed theme wins over the system setting', () => {
      cache({ theme: 'light', accent: 'petrol', palette: 'standard' });
      const theme = setup({ systemDark: true });
      theme.init();
      expect(attributes().theme).toBe('light');
    });

    it.each([
      ['not JSON', '{theme'],
      ['JSON null', 'null'],
      ['an array', '["dark"]'],
      ['a string', '"dark"'],
    ])('falls back to the defaults when the cache is %s', (_, raw) => {
      localStorage.setItem(APPEARANCE_STORAGE_KEY, raw);
      const theme = setup({ systemDark: true });
      theme.init();
      expect(theme.appearance()).toEqual(DEFAULT_APPEARANCE);
      expect(attributes()).toEqual({ theme: 'dark', accent: null, palette: null });
    });

    it('keeps the valid fields and replaces unknown values with the defaults', () => {
      cache({ theme: 'sepia', accent: 'berry', palette: 42, extra: true });
      const theme = setup();
      theme.init();
      expect(theme.appearance()).toEqual({ theme: 'system', accent: 'berry', palette: 'standard' });
    });

    it('starts with the defaults when the storage cannot be read', () => {
      const storage = {
        getItem: () => {
          throw new DOMException('blocked', 'SecurityError');
        },
        setItem: () => {
          throw new DOMException('blocked', 'SecurityError');
        },
      } as unknown as Storage;
      const theme = setup({ systemDark: true, storage });
      expect(() => theme.init()).not.toThrow();
      expect(attributes().theme).toBe('dark');
      expect(() => theme.setAccent('blue')).not.toThrow();
      expect(attributes().accent).toBe('blue');
    });

    it('starts with the defaults when there is no storage', () => {
      const theme = setup({ storage: undefined });
      theme.init();
      expect(theme.appearance()).toEqual(DEFAULT_APPEARANCE);
    });

    it('sets the attributes before the first component renders (provideAppearance)', () => {
      cache({ theme: 'dark', accent: 'violet', palette: 'soft' });
      let seenAtCreation: ReturnType<typeof attributes> | undefined;

      @Component({
        selector: 'ft-probe',
        changeDetection: ChangeDetectionStrategy.OnPush,
        template: '',
      })
      class Probe {
        constructor() {
          seenAtCreation = attributes();
        }
      }

      TestBed.configureTestingModule({
        providers: [
          provideAppearance(),
          { provide: COLOR_SCHEME_QUERY, useValue: new FakeColorScheme(false) },
        ],
      });
      TestBed.createComponent(Probe);
      expect(seenAtCreation).toEqual({ theme: 'dark', accent: 'violet', palette: 'soft' });
    });
  });

  describe('system theme', () => {
    it('follows the system while the choice is "system"', () => {
      const theme = setup({ systemDark: false });
      theme.init();
      system.flip(true);
      expect(theme.theme()).toBe('dark');
      expect(attributes().theme).toBe('dark');
      system.flip(false);
      expect(attributes().theme).toBe('light');
    });

    it('ignores the system while a fixed theme is chosen', () => {
      const theme = setup({ systemDark: false });
      theme.init();
      theme.setTheme('light');
      system.flip(true);
      expect(theme.theme()).toBe('light');
      expect(attributes().theme).toBe('light');
    });

    it('listens only once, also when init() runs twice', () => {
      const theme = setup();
      theme.init();
      theme.init();
      expect(system.listenerCount).toBe(1);
    });

    it('stops listening when the app is destroyed', () => {
      setup().init();
      TestBed.resetTestingModule();
      expect(system.listenerCount).toBe(0);
    });
  });

  describe('the colour around the page (theme-color)', () => {
    /** Pane's page background from its tokens, which the test page has loaded. */
    const background = () => getComputedStyle(root).getPropertyValue('--bg').trim();
    let meta: HTMLMetaElement;

    beforeEach(() => {
      meta = document.createElement('meta');
      meta.name = 'theme-color';
      document.head.append(meta);
    });
    afterEach(() => meta.remove());

    it.each(['light', 'dark'] as const)('is the background of Pane when %s is chosen', (choice) => {
      const theme = setup({ systemDark: choice === 'light' });
      theme.init();
      theme.setTheme(choice);
      expect(attributes().theme).toBe(choice);
      expect(background()).toMatch(/^#[0-9a-f]{6}$/);
      expect(meta.content).toBe(background());
    });

    it('follows the system and the account', () => {
      const theme = setup({ systemDark: false });
      theme.init();
      const light = meta.content;
      system.flip(true);
      expect(meta.content).toBe(background());
      expect(meta.content).not.toBe(light);
      theme.useAccountAppearance({ theme: 'light' });
      expect(meta.content).toBe(light);
    });
  });

  describe("the user's choice on this device", () => {
    it.each<['system' | 'light' | 'dark', boolean, string]>([
      ['dark', false, 'dark'],
      ['light', true, 'light'],
      ['system', true, 'dark'],
      ['system', false, 'light'],
    ])('setTheme(%s) with a dark system = %s → data-theme="%s"', (choice, dark, applied) => {
      const theme = setup({ systemDark: dark });
      theme.init();
      theme.setTheme(choice);
      expect(theme.appearance().theme).toBe(choice);
      expect(attributes().theme).toBe(applied);
    });

    it('caches the theme for the next start', () => {
      const theme = setup();
      theme.init();
      theme.setTheme('dark');
      expect(cached()).toEqual({ theme: 'dark', accent: 'petrol', palette: 'standard' });
    });

    it.each<['petrol' | 'blue' | 'violet' | 'berry', string | null]>([
      ['blue', 'blue'],
      ['violet', 'violet'],
      ['berry', 'berry'],
      ['petrol', null],
    ])('setAccent(%s) → data-accent=%j and cached', (accent, applied) => {
      const theme = setup();
      theme.init();
      theme.setAccent('berry');
      theme.setAccent(accent);
      expect(attributes().accent).toBe(applied);
      expect(cached()).toEqual({ theme: 'system', accent, palette: 'standard' });
    });

    it.each<['standard' | 'soft', string | null]>([
      ['soft', 'soft'],
      ['standard', null],
    ])('setPalette(%s) → data-palette=%j and cached', (palette, applied) => {
      const theme = setup();
      theme.init();
      theme.setPalette('soft');
      theme.setPalette(palette);
      expect(attributes().palette).toBe(applied);
      expect(cached()).toEqual({ theme: 'system', accent: 'petrol', palette });
    });
  });

  describe('the account setting from the server', () => {
    it('applies it and overwrites the device cache (ADR 0003)', () => {
      cache({ theme: 'light', accent: 'blue', palette: 'standard' });
      const theme = setup({ systemDark: false });
      theme.init();
      theme.useAccountAppearance({ theme: 'dark', accent: 'berry', palette: 'soft' });
      expect(attributes()).toEqual({ theme: 'dark', accent: 'berry', palette: 'soft' });
      expect(cached()).toEqual({ theme: 'dark', accent: 'berry', palette: 'soft' });
    });

    it('replaces unknown values with the defaults', () => {
      const theme = setup();
      theme.init();
      theme.useAccountAppearance({ theme: 'dark', accent: 'orange', palette: 'default' });
      expect(theme.appearance()).toEqual({ theme: 'dark', accent: 'petrol', palette: 'standard' });
    });
  });
});
