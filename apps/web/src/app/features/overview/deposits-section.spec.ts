import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { OverviewDepositMonth } from '@fintrack/shared';
import { chartTables, depositMonths } from '../../../testing/overview';
import { provideTestApp, textOf } from '../../../testing/test-app';
import { LanguageService } from '../../i18n/language.service';
import { DepositsSection } from './deposits-section';

@Component({
  imports: [DepositsSection],
  template: `<ft-deposits-section [months]="months()" />`,
})
class Host {
  readonly months = signal<OverviewDepositMonth[]>([]);
}

describe('ft-deposits-section', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), ...provideTestApp()],
    }),
  );

  async function show(months: OverviewDepositMonth[], language: 'de' | 'en' = 'en') {
    TestBed.inject(LanguageService).useAccountLanguage(language);
    const fixture: ComponentFixture<Host> = TestBed.createComponent(Host);
    fixture.componentInstance.months.set(months);
    await fixture.whenStable();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }
  const names = (root: HTMLElement) => [...root.querySelectorAll('h2, h3')].map(textOf);
  const charts = (root: HTMLElement, count: number) =>
    vi.waitFor(() => expect(root.querySelectorAll('pn-bar-chart')).toHaveLength(count));

  it('shows deposits and withdrawals as two charts with their own names, not by colour', async () => {
    const { root } = await show(depositMonths({ 5: [20_000, 0], 4: [15_050, 5_000] }));
    await charts(root, 2);
    expect(names(root)).toEqual(['Deposits per month', 'Deposits', 'Withdrawals']);
    expect(
      [...root.querySelectorAll('pn-bar-chart')].map((chart) => chart.getAttribute('aria-label')),
    ).toEqual(['Deposits of the last 6 months', 'Withdrawals of the last 6 months']);
  });

  it('gives screen readers every value with its month', async () => {
    const { root } = await show(depositMonths({ 5: [20_000, 0], 4: [15_050, 5_000] }));
    await charts(root, 2);
    const [deposits, withdrawals] = chartTables(root);
    expect(deposits).toEqual([
      ['Jul', '€0.00'],
      ['Aug', '€0.00'],
      ['Sept', '€0.00'],
      ['Oct', '€0.00'],
      ['Nov', '€150.50'],
      ['Dec', '€200.00'],
    ]);
    expect(withdrawals?.[4]).toEqual(['Nov', '€50.00']);
  });

  it('keeps the room of a chart free while its code is loading', async () => {
    const { root } = await show(depositMonths({ 5: [1, 1] }));
    const before = [...root.querySelectorAll<HTMLElement>('.ft-chart-room')];
    expect(before.map((room) => room.style.height)).toEqual(['180px', '180px']);
  });

  it('says so instead of an empty chart when nothing was withdrawn', async () => {
    const { root } = await show(depositMonths({ 5: [20_000, 0] }), 'de');
    await charts(root, 1);
    expect(names(root)).toEqual(['Einzahlungen pro Monat', 'Einzahlungen', 'Auszahlungen']);
    expect(textOf(root)).toContain('Keine Auszahlungen in den letzten 6 Monaten');
  });

  it('says so when there were only withdrawals', async () => {
    const { root } = await show(depositMonths({ 5: [0, 20_000] }));
    await charts(root, 1);
    expect(textOf(root)).toContain('No deposits in the last 6 months');
  });

  it('has no chart without any booking, and draws it once there is one', async () => {
    const { fixture, root } = await show(depositMonths());
    expect(names(root)).toEqual(['Deposits per month']);
    expect(textOf(root)).toContain('No data yet');
    expect(root.querySelector('pn-card, .ft-chart-room, pn-bar-chart')).toBeNull();
    fixture.componentInstance.months.set(depositMonths({ 5: [100, 0] }));
    await fixture.whenStable();
    await charts(root, 1);
  });
});
