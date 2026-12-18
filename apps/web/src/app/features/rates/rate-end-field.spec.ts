import { TestBed } from '@angular/core/testing';
import type { RateEndRule } from '@fintrack/shared';
import { fieldOf, provideTestApp, textOf, typeInto } from '../../../testing/test-app';
import { LanguageService } from '../../i18n/language.service';
import { RateEndField } from './rate-end-field';

describe('RateEndField', () => {
  async function create(value: RateEndRule = { type: 'never' }) {
    TestBed.configureTestingModule({ providers: provideTestApp() });
    TestBed.inject(LanguageService).useAccountLanguage('en');
    const fixture = TestBed.createComponent(RateEndField);
    fixture.componentRef.setInput('value', value);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    return {
      root,
      value: () => fixture.componentInstance.value(),
      set: async (name: string, input: unknown) => {
        fixture.componentRef.setInput(name, input);
        await fixture.whenStable();
      },
      pick: async (label: string) => {
        [...root.querySelectorAll('label')].find((one) => textOf(one) === label)?.click();
        await fixture.whenStable();
      },
      type: async (name: string, text: string) => {
        typeInto(root, name, text);
        await fixture.whenStable();
      },
    };
  }
  const fields = (root: HTMLElement) =>
    [...root.querySelectorAll('input:not([type="radio"])')].map((one) => one.getAttribute('name'));
  const group = (root: HTMLElement) => textOf(root.querySelector('pn-field-group'));

  it('offers four ends and shows only the field of the chosen one', async () => {
    const { root, value, pick } = await create();
    expect([...root.querySelectorAll('pn-radio-group label')].map(textOf)).toEqual([
      'Never',
      'When the goal is reached',
      'On a date',
      'After a number of deposits',
    ]);
    expect(fields(root)).toEqual([]);
    await pick('When the goal is reached');
    expect(fields(root)).toEqual([]);
    expect(value()).toEqual({ type: 'goal' });
    await pick('On a date');
    expect(fields(root)).toEqual(['endDate']);
    await pick('After a number of deposits');
    expect(fields(root)).toEqual(['endCount']);
  });

  it('has a date or a number as its value, nothing valid before one is entered', async () => {
    const { value, pick, type } = await create();
    await pick('On a date');
    expect(value()).toEqual({ type: 'date', date: '' });
    await type('endDate', '2027-03-01');
    expect(value()).toEqual({ type: 'date', date: '2027-03-01' });
    await pick('After a number of deposits');
    expect(value()).toEqual({ type: 'count', count: 0 });
    await type('endCount', ' 12 ');
    expect(value()).toEqual({ type: 'count', count: 12 });
    await pick('On a date');
    expect(value()).toEqual({ type: 'date', date: '2027-03-01' });
  });

  it.each(['1.5', '-2', 'two', '1e2'])('takes no number from “%s”', async (text) => {
    const { value, type } = await create({ type: 'count', count: 12 });
    await type('endCount', text);
    expect(value()).toEqual({ type: 'count', count: 0 });
  });

  it.each<[RateEndRule, string, string]>([
    [{ type: 'date', date: '2027-03-01' }, 'endDate', '2027-03-01'],
    [{ type: 'count', count: 24 }, 'endCount', '24'],
  ])('shows the end of a saved rate: %j', async (rule, name, text) => {
    const { root } = await create(rule);
    expect(root.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value).toBe(text);
  });

  it('says that the rate does not go on when the goal starts again', async () => {
    const { root, set, pick } = await create({ type: 'goal' });
    const hint = 'The savings rate then ends and doesn’t go on in the next cycle.';
    expect(group(root)).not.toContain(hint);
    await set('goalRepeats', true);
    expect(group(root)).toContain(hint);
    await pick('Never');
    expect(group(root)).not.toContain(hint);
  });

  it('shows an error at the field of the end, or at the choice without one', async () => {
    const { root, set, pick } = await create({ type: 'count', count: 3 });
    await set('error', 'Check this entry.');
    expect(textOf(fieldOf(root, 'endCount'))).toContain('Check this entry.');
    expect(group(root)).not.toContain('Check this entry.');
    await pick('Never');
    expect(group(root)).toContain('Check this entry.');
    expect(root.querySelector('[data-invalid]')).not.toBeNull();
  });
});
