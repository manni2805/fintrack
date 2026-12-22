import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { OverviewRates } from '@fintrack/shared';
import { ratesPerMonth } from '../../../testing/overview';
import { provideTestApp, textOf } from '../../../testing/test-app';
import { LanguageService } from '../../i18n/language.service';
import { RatesSection } from './rates-section';

const opened: string[] = [];

@Component({
  imports: [RatesSection],
  template: `<ft-rates-section [rates]="rates()" (open)="opened.push($event)" />`,
})
class Host {
  readonly opened = opened;
  readonly rates = signal<OverviewRates>(ratesPerMonth());
}

describe('ft-rates-section', () => {
  beforeEach(() => opened.splice(0));
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), ...provideTestApp()],
    }),
  );

  async function show(rates: OverviewRates, language: 'de' | 'en' = 'en') {
    TestBed.inject(LanguageService).useAccountLanguage(language);
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.rates.set(rates);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the total of the API, not the sum of the rounded goals', async () => {
    const root = await show(ratesPerMonth());
    expect(textOf(root.querySelector('h2'))).toBe('Savings rates per month');
    expect(textOf(root.querySelector('.pn-stat-value'))).toBe('€64.51');
    expect(textOf(root.querySelector('.pn-stat-hint'))).toBe('All rhythms converted to one month');
  });

  it('has a row per goal that opens it', async () => {
    const root = await show(ratesPerMonth(), 'de');
    const rows = [...root.querySelectorAll('pn-list-row')];
    expect(
      rows.map((row) =>
        ['.pn-row-title', '.pn-row-value'].map((c) => textOf(row.querySelector(c))),
      ),
    ).toEqual([
      ['Urlaub Portugal', '45,00 €'],
      ['Fahrrad', '19,50 €'],
    ]);
    rows[1]?.querySelector('button')?.click();
    expect(opened).toEqual(['g2']);
  });

  it('says that there is no data yet without an active savings rate', async () => {
    const root = await show({ totalCents: 0, goals: [] });
    expect(textOf(root)).toContain('No data yet');
    expect(root.querySelector('pn-stat, pn-list')).toBeNull();
  });
});
