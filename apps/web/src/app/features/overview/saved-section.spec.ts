import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { OverviewSavedMonth } from '@fintrack/shared';
import { chartTables, savedMonths } from '../../../testing/overview';
import { provideTestApp, textOf } from '../../../testing/test-app';
import { LanguageService } from '../../i18n/language.service';
import { SavedSection } from './saved-section';

@Component({
  imports: [SavedSection],
  template: `<ft-saved-section [months]="months()" />`,
})
class Host {
  readonly months = signal<OverviewSavedMonth[]>([]);
}

describe('ft-saved-section', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), ...provideTestApp()],
    }),
  );

  async function show(months: OverviewSavedMonth[], language: 'de' | 'en' = 'en') {
    TestBed.inject(LanguageService).useAccountLanguage(language);
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.months.set(months);
    await fixture.whenStable();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }
  const chart = (root: HTMLElement) =>
    vi.waitFor(() => {
      const found = root.querySelector('pn-line-chart');
      expect(found).not.toBeNull();
      return found;
    });

  it('shows what was saved at the end of each month as a line', async () => {
    const { root } = await show(savedMonths([10_000, 163_000]), 'de');
    expect((await chart(root))?.getAttribute('aria-label')).toBe(
      'Angespart am Ende der letzten 12 Monate',
    );
    expect(textOf(root.querySelector('h2'))).toBe('Angespart im Zeitverlauf');
    const [table] = chartTables(root);
    expect(table).toHaveLength(12);
    expect(table?.slice(-2)).toEqual([
      ['Nov', '100,00 €'],
      ['Dez', '1.630,00 €'],
    ]);
  });

  it('keeps amounts below zero', async () => {
    const { root } = await show(savedMonths([-5_000, 2_500]));
    await chart(root);
    expect(chartTables(root)[0]?.slice(-2)).toEqual([
      ['Nov', '−€50.00'],
      ['Dec', '€25.00'],
    ]);
  });

  it('keeps the room of the chart free while its code is loading', async () => {
    const { root } = await show(savedMonths([1]));
    expect(root.querySelector<HTMLElement>('.ft-chart-room')?.style.height).toBe('220px');
  });

  it('says that there is no data yet instead of a line at zero', async () => {
    const { fixture, root } = await show(savedMonths([]));
    expect(textOf(root)).toContain('No data yet');
    expect(root.querySelector('pn-card, .ft-chart-room')).toBeNull();
    fixture.componentInstance.months.set(savedMonths([100]));
    await fixture.whenStable();
    await chart(root);
  });
});
