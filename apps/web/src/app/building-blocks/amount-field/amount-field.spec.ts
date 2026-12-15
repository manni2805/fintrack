import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoTestingModule } from '@jsverse/transloco';
import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import { provideIcuTranspiler } from '../../i18n/icu-transpiler';
import { type AppLang, LanguageService } from '../../i18n/language.service';
import { translocoConfig } from '../../i18n/transloco-config';
import { AmountField } from './amount-field';

/** No-break space, as `Intl` puts it between a German amount and "€". */
const NBSP = ' ';

@Component({
  imports: [ReactiveFormsModule, AmountField],
  template: `<ft-amount-field
    label="Amount"
    [hint]="hint()"
    [error]="error()"
    [signed]="signed()"
    [overdrawn]="overdrawn()"
    [formControl]="control"
  />`,
})
class Host {
  readonly control = new FormControl<number | null>(null, [
    Validators.required,
    Validators.min(1),
    Validators.max(50_000),
  ]);
  readonly hint = signal<string | undefined>(undefined);
  readonly error = signal<string | undefined>(undefined);
  readonly signed = signal(false);
  readonly overdrawn = signal(false);
}

describe('AmountField', () => {
  const render = async (lang: AppLang, control?: FormControl<number | null>) => {
    TestBed.configureTestingModule({
      imports: [
        Host,
        TranslocoTestingModule.forRoot({ langs: { de, en }, translocoConfig, preloadLangs: true }),
      ],
      providers: [provideIcuTranspiler()],
    });
    const language = TestBed.inject(LanguageService);
    language.use(lang);
    const fixture = TestBed.createComponent(Host);
    if (control) fixture.componentInstance.control.setValidators(control.validator);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const input = () => element.querySelector('input')!;
    const stable = () => fixture.whenStable();
    const type = async (text: string) => {
      input().value = text;
      input().dispatchEvent(new Event('input'));
      await stable();
    };
    const blur = async () => {
      input().dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      await stable();
    };
    const hint = () => element.querySelector('.pn-field-hint')?.textContent?.trim();
    return { fixture, host: fixture.componentInstance, element, input, type, blur, hint, language };
  };

  afterEach(() => document.documentElement.setAttribute('lang', 'en'));

  describe('the field', () => {
    it('is a Pane text field with a visible label and the decimal keyboard', async () => {
      const { element, input } = await render('en');
      expect(element.querySelector('pn-text-field')).not.toBeNull();
      expect(element.querySelector('label')?.textContent?.trim()).toBe('Amount');
      expect(element.querySelector('label')?.htmlFor).toBe(input().id);
      expect(input().getAttribute('inputmode')).toBe('decimal');
      expect(input().type).toBe('text');
    });

    it('shows "€" before the amount in English (prefix)', async () => {
      const { element, input } = await render('en');
      const affixes = element.querySelectorAll('.pn-field-affix');
      expect(affixes).toHaveLength(1);
      expect(affixes[0]!.textContent?.trim()).toBe('€');
      expect(affixes[0]!.compareDocumentPosition(input())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it('shows "€" after the amount in German (suffix)', async () => {
      const { element, input } = await render('de');
      const affixes = element.querySelectorAll('.pn-field-affix');
      expect(affixes).toHaveLength(1);
      expect(affixes[0]!.textContent?.trim()).toBe('€');
      expect(affixes[0]!.compareDocumentPosition(input())).toBe(Node.DOCUMENT_POSITION_PRECEDING);
    });

    it('moves the sign when the language switches', async () => {
      const { element, input, language, fixture } = await render('en');
      language.use('de');
      await fixture.whenStable();
      const affix = element.querySelector('.pn-field-affix')!;
      expect(affix.compareDocumentPosition(input())).toBe(Node.DOCUMENT_POSITION_PRECEDING);
    });

    it('lets screen readers hear the sign once, through the description', async () => {
      const { element, input } = await render('en');
      const affix = element.querySelector('.pn-field-affix')!;
      expect(input().getAttribute('aria-describedby')).toContain(affix.id);
    });

    it('marks the input as required when the control has Validators.required', async () => {
      const { input } = await render('en');
      expect(input().required).toBe(true);
    });

    it('is not required without Validators.required', async () => {
      const { input } = await render('en', new FormControl<number | null>(null));
      expect(input().required).toBe(false);
    });
  });

  describe('as a form control (ControlValueAccessor)', () => {
    it.each<[AppLang, string, number]>([
      ['de', '12,50', 1250],
      ['de', '1.234,5', 123450],
      ['de', '1234.5', 123450],
      ['en', '1,234.56', 123456],
      ['en', '0', 0],
      ['en', ' 7 ', 700],
    ])('%s: typing %j sets the value to %i cents', async (lang, text, cents) => {
      const { host, type } = await render(lang);
      await type(text);
      expect(host.control.value).toBe(cents);
      expect(host.control.dirty).toBe(true);
    });

    it('sets the value to null when the field is emptied', async () => {
      const { host, type } = await render('en');
      await type('12');
      await type('   ');
      expect(host.control.value).toBeNull();
      expect(host.control.hasError('amount')).toBe(false);
      expect(host.control.hasError('required')).toBe(true);
    });

    it.each(['abc', '12.3456', '-5', '€12', '1 000', '1000000000'])(
      'sets the value to null and reports an amount error for %j',
      async (text) => {
        const { host, type } = await render('en', new FormControl<number | null>(null));
        await type(text);
        expect(host.control.value).toBeNull();
        expect(host.control.errors).toEqual({ amount: true });
      },
    );

    it.each<[AppLang, number, string]>([
      ['de', 123456, '1.234,56'],
      ['en', 123456, '1,234.56'],
      ['en', 5, '0.05'],
    ])('%s: shows a value of %i cents as %j', async (lang, cents, text) => {
      const { host, input, fixture } = await render(lang);
      host.control.setValue(cents);
      await fixture.whenStable();
      expect(input().value).toBe(text);
      expect(host.control.hasError('amount')).toBe(false);
    });

    it.each<[AppLang, AppLang, number, string]>([
      ['de', 'en', 123450, '1,234.50'],
      ['en', 'de', 123450, '1.234,50'],
    ])(
      '%s → %s: shows the value again in the new language (%i cents → %j)',
      async (from, to, cents, text) => {
        const { host, input, language, fixture } = await render(from);
        host.control.setValue(cents);
        await fixture.whenStable();
        language.use(to);
        await fixture.whenStable();
        expect(input().value).toBe(text);
        expect(host.control.value).toBe(cents);
        expect(host.control.dirty).toBe(false);
      },
    );

    it('rewrites typed text in the new language without changing the value', async () => {
      const { host, input, type, language, fixture } = await render('de');
      await type('1234,5');
      language.use('en');
      await fixture.whenStable();
      expect(input().value).toBe('1,234.50');
      expect(host.control.value).toBe(123450);
    });

    it('keeps text that is no amount as typed after a language switch', async () => {
      const { host, input, type, language, fixture } = await render('en');
      await type('12,3,4');
      language.use('de');
      await fixture.whenStable();
      expect(input().value).toBe('12,3,4');
      expect(host.control.hasError('amount')).toBe(true);
    });

    it('keeps an empty field empty after a language switch', async () => {
      const { input, language, fixture } = await render('en');
      language.use('de');
      await fixture.whenStable();
      expect(input().value).toBe('');
    });

    it('shows nothing for null, e.g. after reset()', async () => {
      const { host, input, type, fixture } = await render('en');
      await type('12');
      host.control.reset();
      await fixture.whenStable();
      expect(input().value).toBe('');
    });

    it('becomes touched when the focus leaves the field', async () => {
      const { host, blur } = await render('en');
      expect(host.control.touched).toBe(false);
      await blur();
      expect(host.control.touched).toBe(true);
    });

    it('is disabled with the control', async () => {
      const { host, input, fixture } = await render('en');
      host.control.disable();
      await fixture.whenStable();
      expect(input().disabled).toBe(true);
      host.control.enable();
      await fixture.whenStable();
      expect(input().disabled).toBe(false);
    });
  });

  describe('for balances (signed)', () => {
    const renderSigned = async (lang: AppLang, overdrawn = false) => {
      const field = await render(lang, new FormControl<number | null>(null));
      field.host.overdrawn.set(overdrawn);
      field.host.signed.set(true);
      await field.fixture.whenStable();
      const box = () => field.element.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      const toggle = async () => {
        box().click();
        await field.fixture.whenStable();
      };
      return { ...field, box, toggle };
    };

    it('keeps the decimal keyboard and offers “Overdrawn”, which other amounts do not have', async () => {
      const { input, box, element } = await renderSigned('en');
      expect(input().getAttribute('inputmode')).toBe('decimal');
      expect(box().checked).toBe(false);
      expect(box().closest('label')?.textContent?.trim()).toBe('Overdrawn');
      TestBed.resetTestingModule();
      expect((await render('en')).element.querySelector('input[type="checkbox"]')).toBeNull();
      element.remove();
    });

    it('makes the amount negative while “Overdrawn” is on', async () => {
      const { host, input, type, toggle } = await renderSigned('en');
      await type('120.50');
      await toggle();
      expect(host.control.value).toBe(-12_050);
      expect(input().value).toBe('120.50');
      await type('80');
      expect(host.control.value).toBe(-8_000);
      await toggle();
      expect(host.control.value).toBe(8_000);
    });

    it('knows no negative zero, and stays empty without an amount', async () => {
      const { host, type, toggle } = await renderSigned('en');
      await toggle();
      expect(host.control.value).toBeNull();
      await type('0');
      expect(Object.is(host.control.value, 0)).toBe(true);
    });

    it.each(['-1.234,5', '−1.234,5'])(
      'turns “Overdrawn” on for a minus that is typed or pasted (%s)',
      async (text) => {
        const { host, input, box, type, blur, toggle } = await renderSigned('de');
        await type(text);
        expect(box().checked).toBe(true);
        expect(host.control.value).toBe(-123_450);
        expect(host.control.errors).toBeNull();
        // The box says it from now on, so the sign is not shown twice.
        await blur();
        expect(input().value).toBe('1.234,5');
        expect(host.control.value).toBe(-123_450);
        await toggle();
        expect(host.control.value).toBe(123_450);
      },
    );

    it('turns “Overdrawn” off again when the minus is deleted or the box is cleared', async () => {
      const { host, input, box, type, toggle } = await renderSigned('en');
      await type('-5');
      await type('5');
      expect(box().checked).toBe(false);
      expect(host.control.value).toBe(500);
      await type('-5');
      await toggle();
      expect(input().value).toBe('5');
      expect(host.control.value).toBe(500);
    });

    it('is empty, not wrong, after a minus alone', async () => {
      const { host, input, box, type, blur } = await renderSigned('en');
      await type('-');
      await blur();
      expect(input().value).toBe('');
      expect(host.control.errors).toBeNull();
      expect(box().checked).toBe(true);
    });

    it('shows a negative value with “Overdrawn” on, also in the other language', async () => {
      const { host, input, box, language, fixture } = await renderSigned('de');
      host.control.setValue(-123_450);
      await fixture.whenStable();
      expect([input().value, box().checked]).toEqual(['1.234,50', true]);
      language.use('en');
      await fixture.whenStable();
      expect([input().value, box().checked]).toEqual(['1,234.50', true]);
      expect(host.control.value).toBe(-123_450);
    });

    it('can start with “Overdrawn” on while it is empty', async () => {
      const { host, box, type } = await renderSigned('en', true);
      expect(box().checked).toBe(true);
      await type('20');
      expect(host.control.value).toBe(-2_000);
    });

    it('is not “left” while the focus moves from the amount to “Overdrawn”', async () => {
      const { host, input, box } = await renderSigned('en');
      input().dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: box() }));
      expect(host.control.touched).toBe(false);
    });

    it('disables “Overdrawn” with the control', async () => {
      const { host, box, fixture } = await renderSigned('en');
      host.control.disable();
      await fixture.whenStable();
      expect(box().disabled).toBe(true);
    });
  });

  describe('errors', () => {
    it('shows no error before the field was touched', async () => {
      const { input, hint, type } = await render('en');
      await type('abc');
      expect(hint()).toBeUndefined();
      expect(input().getAttribute('aria-invalid')).toBeNull();
    });

    it.each<[AppLang, string, string]>([
      ['en', 'abc', 'Enter an amount such as 12.50.'],
      ['de', 'abc', 'Gib einen Betrag ein, z. B. 12,50.'],
      ['en', '', 'Enter an amount.'],
      ['de', '', 'Gib einen Betrag ein.'],
      ['en', '0', 'Enter an amount above €0.00.'],
      ['de', '0', `Gib einen Betrag über 0,00${NBSP}€ ein.`],
      ['en', '500.01', 'Enter at most €500.00.'],
      ['de', '500,01', `Gib höchstens 500,00${NBSP}€ ein.`],
    ])('%s: %j after blur → %j at the field', async (lang, text, message) => {
      const { input, hint, type, blur } = await render(lang);
      await type(text);
      await blur();
      expect(hint()).toBe(message);
      expect(input().getAttribute('aria-invalid')).toBe('true');
      expect(input().getAttribute('aria-describedby')).toContain(input().id + '-hint');
    });

    it('names a minimum above one cent', async () => {
      const { hint, type, blur } = await render(
        'en',
        new FormControl<number | null>(null, Validators.min(100)),
      );
      await type('0.99');
      await blur();
      expect(hint()).toBe('Enter at least €1.00.');
    });

    it('clears the error when the input becomes valid', async () => {
      const { input, hint, type, blur } = await render('en');
      await type('abc');
      await blur();
      await type('12.5');
      expect(hint()).toBeUndefined();
      expect(input().getAttribute('aria-invalid')).toBeNull();
    });

    it('translates the error again after a language switch', async () => {
      const { hint, type, blur, language, fixture } = await render('en');
      await type('abc');
      await blur();
      language.use('de');
      await fixture.whenStable();
      expect(hint()).toBe('Gib einen Betrag ein, z. B. 12,50.');
    });

    it('shows an error of the screen instead of its own', async () => {
      const { host, hint, type, blur, fixture } = await render('en');
      host.error.set('At most €80.00 – that’s how much is saved.');
      await fixture.whenStable();
      expect(hint()).toBe('At most €80.00 – that’s how much is saved.');
      await type('abc');
      await blur();
      expect(hint()).toBe('At most €80.00 – that’s how much is saved.');
    });
  });

  describe('live hint', () => {
    it('passes the hint through and updates it while typing', async () => {
      const { host, hint, fixture } = await render('en');
      host.hint.set('+€0.00 · Balance afterwards €80.00');
      await fixture.whenStable();
      expect(hint()).toBe('+€0.00 · Balance afterwards €80.00');
      host.hint.set('+€12.00 · Balance afterwards €92.00');
      await fixture.whenStable();
      expect(hint()).toBe('+€12.00 · Balance afterwards €92.00');
    });

    it('is replaced by an error in the same place', async () => {
      const { host, hint, type, blur, fixture } = await render('en');
      host.hint.set('+€0.00 · Balance afterwards €80.00');
      await fixture.whenStable();
      await type('abc');
      await blur();
      expect(hint()).toBe('Enter an amount such as 12.50.');
    });
  });
});
