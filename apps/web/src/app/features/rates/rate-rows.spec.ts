import { TestBed } from '@angular/core/testing';
import type { RateInfo } from '@fintrack/shared';
import { NOW } from '../../../testing/accounts';
import { rateInfo } from '../../../testing/goals';
import { provideTestApp, textOf } from '../../../testing/test-app';
import { CLOCK } from '../../core/clock';
import { LanguageService } from '../../i18n/language.service';
import { RateRows } from './rate-rows';

const BOOKED = '€495.00 booked in 11 deposits';

describe('RateRows', () => {
  async function create(rates: RateInfo[], inputs: Record<string, unknown> = {}) {
    TestBed.configureTestingModule({
      providers: [...provideTestApp(), { provide: CLOCK, useValue: () => NOW }],
    });
    TestBed.inject(LanguageService).useAccountLanguage('en');
    const fixture = TestBed.createComponent(RateRows);
    fixture.componentRef.setInput('rates', rates);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }
  const lines = (root: HTMLElement) => [...root.querySelectorAll('.pn-row-sub')].map(textOf);

  it('says when the next deposit comes and when a rate ends', async () => {
    const root = await create([
      rateInfo(),
      rateInfo({ id: 'r2', endRule: { type: 'never' } }),
      rateInfo({ id: 'r3', status: 'ended', nextDate: null }),
    ]);
    expect(lines(root)).toEqual([
      `Next: 28 Dec · Until the goal ${BOOKED}`,
      `Next: 28 Dec ${BOOKED}`,
      BOOKED,
    ]);
    expect(textOf(root.querySelectorAll('pn-list-row')[2])).toContain('Ended');
  });

  // The API ends it at its next date, without a deposit, so that date must not be announced.
  it('says that a rate “until the goal” ends once the goal is reached', async () => {
    const root = await create(
      [
        rateInfo(),
        rateInfo({ id: 'r2', endRule: { type: 'never' } }),
        rateInfo({ id: 'r3', status: 'ended', nextDate: null }),
      ],
      { goalReached: true },
    );
    expect(lines(root)).toEqual([
      `Ends because the goal is reached ${BOOKED}`,
      `Next: 28 Dec ${BOOKED}`,
      BOOKED,
    ]);
  });

  // Longer texts are cut at 320 px, as a row has two lines for them.
  it('is short in German', async () => {
    const root = await create([
      rateInfo({ nextDate: '2027-01-28' }),
      rateInfo({ id: 'r2', endRule: { type: 'count', count: 24 } }),
    ]);
    TestBed.inject(LanguageService).useAccountLanguage('de');
    await vi.waitFor(() =>
      expect(lines(root).map((line) => line.replace(/\s/g, ' '))).toEqual([
        'Nächste: 28. Jan. 2027 · Bis Ziel 495,00 € in 11 Einzahlungen',
        'Nächste: 28. Dez. · 24-mal 495,00 € in 11 Einzahlungen',
      ]),
    );
  });

  it('says that there is none', async () => {
    expect(textOf(await create([]))).toBe('No savings rates yet');
  });
});
