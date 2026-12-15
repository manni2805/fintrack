import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { GOAL_ICONS } from '@fintrack/shared';
import { TranslocoTestingModule } from '@jsverse/transloco';
import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import { provideFinTrackIcons } from '../../core/icons/fintrack-icons';
import { provideIcuTranspiler } from '../../i18n/icu-transpiler';
import { type AppLang, LanguageService } from '../../i18n/language.service';
import { translocoConfig } from '../../i18n/transloco-config';
import { IconPicker } from './icon-picker';

@Component({
  imports: [ReactiveFormsModule, IconPicker],
  template: `<button type="button" id="before">Before</button>
    <ft-icon-picker label="Icon" [formControl]="control" />
    <button type="button" id="after">After</button>`,
})
class Host {
  readonly control = new FormControl<string | null>(null);
}

describe('IconPicker', () => {
  let scrolled: { element: Element; options: unknown }[] = [];

  beforeEach(() => {
    scrolled = [];
    // jsdom has no layout and no scrollIntoView.
    Element.prototype.scrollIntoView = function (this: Element, options?: unknown) {
      scrolled.push({ element: this, options });
    };
  });

  afterEach(() => {
    delete (Element.prototype as Partial<Element>).scrollIntoView;
    document.documentElement.setAttribute('lang', 'en');
  });

  const render = async (lang: AppLang, value: string | null = null) => {
    TestBed.configureTestingModule({
      imports: [
        Host,
        TranslocoTestingModule.forRoot({ langs: { de, en }, translocoConfig, preloadLangs: true }),
      ],
      providers: [provideIcuTranspiler(), provideFinTrackIcons()],
    });
    const language = TestBed.inject(LanguageService);
    language.use(lang);
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.control.setValue(value);
    document.body.append(fixture.nativeElement);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const options = () => [...element.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    const option = (icon: string) => options()[GOAL_ICONS.indexOf(icon as never)]!;
    const checked = () => options().filter((o) => o.getAttribute('aria-checked') === 'true');
    const tabStops = () => options().filter((o) => o.tabIndex === 0);
    const press = async (target: HTMLElement, key: string) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      await fixture.whenStable();
      return event;
    };
    return {
      fixture,
      control: fixture.componentInstance.control,
      element,
      language,
      options,
      option,
      checked,
      tabStops,
      press,
    };
  };

  describe('radio semantics', () => {
    it('is a radio group named by its label', async () => {
      const { element } = await render('en');
      const group = element.querySelector('ft-icon-picker')!;
      expect(group.getAttribute('role')).toBe('radiogroup');
      expect(group.getAttribute('aria-label')).toBe('Icon');
    });

    it('offers every goal icon as a radio, in the order of GOAL_ICONS', async () => {
      const { options } = await render('en');
      expect(options()).toHaveLength(GOAL_ICONS.length);
      for (const option of options()) {
        expect(option.tagName).toBe('BUTTON');
        expect(option.type).toBe('button');
        expect(option.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
      }
    });

    it.each<[AppLang, string, string]>([
      ['en', 'piggy-bank', 'Piggy bank'],
      ['de', 'piggy-bank', 'Sparschwein'],
      ['en', 'graduation-cap', 'Graduation cap'],
      ['de', 'plane', 'Flugzeug'],
    ])('%s: names the %s icon %j', async (lang, icon, name) => {
      const { option } = await render(lang);
      expect(option(icon).getAttribute('aria-label')).toBe(name);
    });

    it('has a name for every icon in both languages', async () => {
      for (const [lang, file] of [
        ['de', de],
        ['en', en],
      ] as const) {
        const names = (file.goal as unknown as { icons: Record<string, string> }).icons;
        expect(Object.keys(names).sort(), lang).toEqual([...GOAL_ICONS].sort());
      }
    });

    it('relabels the icons after a language switch', async () => {
      const { option, language, fixture } = await render('en');
      language.use('de');
      await fixture.whenStable();
      expect(option('car').getAttribute('aria-label')).toBe('Auto');
    });
  });

  describe('selection and roving tabindex', () => {
    it('without a value: nothing checked, the first icon is the only tab stop', async () => {
      const { checked, tabStops, options } = await render('en');
      expect(checked()).toHaveLength(0);
      expect(tabStops()).toEqual([options()[0]]);
    });

    it('with a value: that icon is checked and the only tab stop', async () => {
      const { checked, tabStops, option } = await render('en', 'car');
      expect(checked()).toEqual([option('car')]);
      expect(tabStops()).toEqual([option('car')]);
    });

    it('treats an unknown value as no selection', async () => {
      const { checked, tabStops, options } = await render('en', 'rocket');
      expect(checked()).toHaveLength(0);
      expect(tabStops()).toEqual([options()[0]]);
    });

    it('selects an icon on click and sets the form value', async () => {
      const { control, option, checked, fixture } = await render('en');
      option('gift').click();
      await fixture.whenStable();
      expect(control.value).toBe('gift');
      expect(control.dirty).toBe(true);
      expect(checked()).toEqual([option('gift')]);
    });

    it('follows a value set by the form', async () => {
      const { control, option, checked, fixture } = await render('en', 'car');
      control.setValue('music');
      await fixture.whenStable();
      expect(checked()).toEqual([option('music')]);
    });
  });

  describe('keyboard', () => {
    it.each([
      ['ArrowRight', 'car', 'bike'],
      ['ArrowDown', 'car', 'bike'],
      ['ArrowLeft', 'car', 'plane'],
      ['ArrowUp', 'car', 'plane'],
      ['ArrowRight', 'globe', 'target'],
      ['ArrowLeft', 'target', 'globe'],
      ['Home', 'car', 'target'],
      ['End', 'car', 'globe'],
    ])('%s on %s selects and focuses %s', async (key, from, to) => {
      const { control, option, press } = await render('en', from);
      option(from).focus();
      const event = await press(option(from), key);
      expect(control.value).toBe(to);
      expect(document.activeElement).toBe(option(to));
      expect(option(to).tabIndex).toBe(0);
      expect(option(from).tabIndex).toBe(-1);
      expect(event.defaultPrevented).toBe(true);
    });

    it('starts at the first icon when nothing is selected', async () => {
      const { control, options, press } = await render('en');
      options()[0]!.focus();
      await press(options()[0]!, 'ArrowRight');
      expect(control.value).toBe('plane');
    });

    it('ignores other keys', async () => {
      const { control, option, press } = await render('en', 'car');
      const event = await press(option('car'), 'a');
      expect(control.value).toBe('car');
      expect(event.defaultPrevented).toBe(false);
    });
  });

  describe('scrolling', () => {
    it('scrolls the selected icon into view on open, without scrolling the page', async () => {
      const { option } = await render('en', 'heart-pulse');
      const last = scrolled.at(-1);
      expect(last?.element).toBe(option('heart-pulse'));
      expect(last?.options).toEqual({ block: 'nearest', inline: 'center' });
    });

    it('does not scroll without a selection', async () => {
      await render('en');
      expect(scrolled).toHaveLength(0);
    });

    it('scrolls the icon chosen with the keyboard into view', async () => {
      const { option, press } = await render('en', 'car');
      option('car').focus();
      await press(option('car'), 'End');
      expect(scrolled.at(-1)?.element).toBe(option('globe'));
    });

    it('is a row that can be swiped on a phone, and wraps from 840 px on', () => {
      // jsdom applies every media query, so the rules are read instead of the computed style.
      const row = (rules: CSSRuleList) =>
        [...rules].find(
          (rule): rule is CSSStyleRule =>
            rule instanceof CSSStyleRule && rule.selectorText === '.ft-icon-picker-row',
        )?.style;
      const rules = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]);
      const wide = rules
        .filter((rule) => rule instanceof CSSMediaRule)
        .filter((rule) => rule.conditionText === '(min-width: 840px)')
        .map((rule) => row(rule.cssRules))
        .find(Boolean);
      const phone = [...document.styleSheets].map((sheet) => row(sheet.cssRules)).find(Boolean);
      expect(phone?.getPropertyValue('overflow-x')).toBe('auto');
      expect(phone?.getPropertyValue('flex-wrap')).toBe('');
      expect(wide?.getPropertyValue('overflow-x')).toBe('visible');
      expect(wide?.getPropertyValue('flex-wrap')).toBe('wrap');
    });
  });

  describe('form state', () => {
    it('becomes touched when the focus leaves the group', async () => {
      const { control, option, fixture, element } = await render('en', 'car');
      option('car').dispatchEvent(
        new FocusEvent('focusout', { bubbles: true, relatedTarget: option('bike') }),
      );
      expect(control.touched).toBe(false);
      option('car').dispatchEvent(
        new FocusEvent('focusout', {
          bubbles: true,
          relatedTarget: element.querySelector('#after'),
        }),
      );
      await fixture.whenStable();
      expect(control.touched).toBe(true);
    });

    it('is disabled with the control', async () => {
      const { control, options, element, fixture } = await render('en', 'car');
      control.disable();
      await fixture.whenStable();
      expect(options().every((o) => o.disabled)).toBe(true);
      expect(element.querySelector('ft-icon-picker')!.getAttribute('aria-disabled')).toBe('true');
    });
  });
});
