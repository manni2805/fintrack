import { TestBed } from '@angular/core/testing';
import type { RepeatRule } from '@fintrack/shared';
import {
  choose as chooseOption,
  fieldOf,
  provideTestApp,
  textOf,
  typeInto,
} from '../../../testing/test-app';
import { LanguageService } from '../../i18n/language.service';
import { RepeatField } from './repeat-field';

describe('RepeatField', () => {
  async function create(value: RepeatRule = { type: 'none' }) {
    TestBed.configureTestingModule({ providers: provideTestApp() });
    TestBed.inject(LanguageService).useAccountLanguage('en');
    const fixture = TestBed.createComponent(RepeatField);
    fixture.componentRef.setInput('value', value);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const choose = async (label: string, option: string) => {
      chooseOption(root, label, option);
      await fixture.whenStable();
    };
    const every = async (text: string) => {
      typeInto(root, 'every', text);
      await fixture.whenStable();
    };
    return { root, choose, every, fixture, value: () => fixture.componentInstance.value() };
  }
  const selected = (root: HTMLElement) =>
    [...root.querySelectorAll('select')].map((select) => textOf(select.selectedOptions[0]));

  it('offers every rhythm and does not repeat at first', async () => {
    const { root, value } = await create();
    expect([...root.querySelectorAll('option')].map(textOf)).toEqual([
      'Don’t repeat',
      'Weekly',
      'Monthly',
      'Quarterly',
      'Half-yearly',
      'Yearly',
      'Custom',
    ]);
    expect(selected(root)).toEqual(['Don’t repeat']);
    expect(value()).toEqual({ type: 'none' });
  });

  it('asks for the rhythm of a savings rate, which always repeats', async () => {
    const { root, fixture, value } = await create({ type: 'monthly' });
    fixture.componentRef.setInput('always', true);
    await fixture.whenStable();
    expect(textOf(root.querySelector('label'))).toBe('Rhythm');
    expect([...root.querySelectorAll('option')].map(textOf)).not.toContain('Don’t repeat');
    expect(selected(root)).toEqual(['Monthly']);
    expect(value()).toEqual({ type: 'monthly' });
  });

  it('has the chosen rhythm as its value', async () => {
    const { root, choose, value } = await create();
    await choose('Repeat', 'Yearly');
    expect(value()).toEqual({ type: 'yearly' });
    expect(root.querySelector('input')).toBeNull();
  });

  it('repeats every n days, weeks, months or years', async () => {
    const { choose, every, value } = await create();
    await choose('Repeat', 'Custom');
    expect(value()).toEqual({ type: 'custom', every: 1, unit: 'month' });
    await every('2');
    await choose('Unit', 'Weeks');
    expect(value()).toEqual({ type: 'custom', every: 2, unit: 'week' });
  });

  it('shows the custom rhythm of a goal', async () => {
    const { root } = await create({ type: 'custom', every: 5, unit: 'year' });
    expect(selected(root)).toEqual(['Custom', 'Years']);
    expect(root.querySelector('input')?.value).toBe('5');
  });

  it.each(['', '0', '1000', '1.5', '-2', 'two'])('has no value for “every %s”', async (text) => {
    const { every, value } = await create({ type: 'custom', every: 5, unit: 'year' });
    await every(text);
    expect(value()).toBeUndefined();
  });

  it('shows an error at the number, or at the rhythm without one', async () => {
    const { root, choose, fixture } = await create();
    fixture.componentRef.setInput('error', 'Check this entry.');
    await fixture.whenStable();
    expect(textOf(root.querySelector('pn-select'))).toContain('Check this entry.');
    await choose('Repeat', 'Custom');
    expect(textOf(root.querySelector('pn-select'))).not.toContain('Check this entry.');
    expect(textOf(fieldOf(root, 'every'))).toContain('Check this entry.');
  });
});
