import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import { CLOCK } from '../../core/clock';
import { provideFinTrackIcons } from '../../core/icons/fintrack-icons';
import { provideIcuTranspiler } from '../../i18n/icu-transpiler';
import { type AppLang, LanguageService } from '../../i18n/language.service';
import { translocoConfig } from '../../i18n/transloco-config';
import { GoalHeaderCard } from './goal-header-card';
import type { GoalView } from './goal-view';

const NBSP = ' ';

const CAR: GoalView = {
  id: 'g1',
  name: 'Car insurance',
  icon: 'car',
  savedCents: 49500,
  targetCents: 54000,
  dueDate: '2027-01-01',
};

@Component({
  imports: [GoalHeaderCard],
  template: `<ft-goal-header-card [goal]="goal()" [cycle]="cycle()" />`,
})
class Host {
  readonly goal = signal<GoalView>(CAR);
  readonly cycle = signal<number | null>(null);
}

describe('GoalHeaderCard', () => {
  const render = async (lang: AppLang, change: (host: Host) => void = () => undefined) => {
    TestBed.configureTestingModule({
      imports: [
        Host,
        TranslocoTestingModule.forRoot({ langs: { de, en }, translocoConfig, preloadLangs: true }),
      ],
      providers: [
        provideIcuTranspiler(),
        provideFinTrackIcons(),
        { provide: CLOCK, useValue: () => new Date(2026, 11, 8) },
      ],
    });
    const language = TestBed.inject(LanguageService);
    language.use(lang);
    const fixture = TestBed.createComponent(Host);
    change(fixture.componentInstance);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const text = (selector: string) => element.querySelector(selector)?.textContent?.trim();
    const figures = () =>
      [...element.querySelectorAll('dt')].map((term) => [
        term.textContent?.trim(),
        term.nextElementSibling?.textContent?.trim(),
      ]);
    return { fixture, host: fixture.componentInstance, element, language, text, figures };
  };

  afterEach(() => document.documentElement.setAttribute('lang', 'en'));

  it('is a Pane card with the goal tile (decorative icon)', async () => {
    const { element } = await render('en');
    const card = element.querySelector('pn-card');
    expect(card).not.toBeNull();
    const icon = card!.querySelector('.ft-goal-icon svg');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.querySelector('path')?.getAttribute('d')).toContain('M19 17h2');
  });

  it.each<[AppLang, string, string]>([
    ['en', 'Progress of Car insurance', '91%'],
    ['de', 'Fortschritt von Car insurance', `91${NBSP}%`],
  ])(
    '%s: a half progress ring with a label and the percent in the centre',
    async (lang, label, pct) => {
      const { element } = await render(lang);
      const ring = element.querySelector('pn-progress-ring')!;
      expect(ring.classList).toContain('pn-ring-half');
      expect(ring.getAttribute('role')).toBe('progressbar');
      expect(ring.getAttribute('aria-label')).toBe(label);
      expect(ring.getAttribute('aria-valuenow')).toBe(String(49500 / 54000));
      expect(ring.querySelector('.pn-ring-label')?.textContent?.trim()).toBe(pct);
    },
  );

  it.each<[AppLang, string, string]>([
    ['en', '€0.00', '€540.00'],
    ['de', `0,00${NBSP}€`, `540,00${NBSP}€`],
  ])('%s: zero and the target under the ends of the arc', async (lang, zero, target) => {
    const { element } = await render(lang);
    const ends = [...element.querySelectorAll('.ft-goal-header-ends > span')].map((end) =>
      end.textContent?.trim(),
    );
    expect(ends).toEqual([zero, target]);
    // Part of the card, not of the ring.
    expect(element.querySelector('pn-progress-ring .ft-goal-header-ends')).toBeNull();
  });

  it.each<[AppLang, string[][]]>([
    [
      'en',
      [
        ['Saved', '€495.00'],
        ['Still missing', '€45.00'],
      ],
    ],
    [
      'de',
      [
        ['Angespart', `495,00${NBSP}€`],
        ['Fehlt noch', `45,00${NBSP}€`],
      ],
    ],
  ])('%s: "Saved" and "Still missing" as a description list', async (lang, expected) => {
    const { figures } = await render(lang);
    expect(figures()).toEqual(expected);
  });

  it('sets both amounts in the same type, so that they share a baseline', async () => {
    const { element } = await render('en');
    const values = [...element.querySelectorAll('dd')];
    expect(values.map((value) => value.className)).toEqual(['t-headline', 't-headline']);
    expect(element.querySelector('dd *')).toBeNull();
  });

  it('never shows a negative amount still missing', async () => {
    const { figures } = await render('en', (host) => host.goal.set({ ...CAR, savedCents: 60000 }));
    expect(figures()[1]).toEqual(['Still missing', '€0.00']);
  });

  it('shows no cycle for a goal that does not repeat', async () => {
    const { element } = await render('en');
    expect(element.querySelector('.ft-goal-header-cycle')).toBeNull();
  });

  it.each<[AppLang, string]>([
    ['en', 'Cycle 3'],
    ['de', 'Durchlauf 3'],
  ])('%s: shows the cycle of a repeating goal', async (lang, cycle) => {
    const { text } = await render(lang, (host) => host.cycle.set(3));
    expect(text('.ft-goal-header-cycle')).toBe(cycle);
  });

  it('follows a language switch', async () => {
    const { figures, language, fixture } = await render('en');
    language.use('de');
    await fixture.whenStable();
    expect(figures()[0]).toEqual(['Angespart', `495,00${NBSP}€`]);
  });
});
