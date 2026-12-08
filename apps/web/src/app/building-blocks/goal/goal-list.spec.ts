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
import { GoalList } from './goal-list';
import type { GoalView } from './goal-view';

const NBSP = ' ';
const NOW = new Date(2026, 11, 8, 10, 30);

const GOALS: GoalView[] = [
  {
    id: 'g1',
    name: 'Car insurance',
    icon: 'car',
    savedCents: 49500,
    targetCents: 54000,
    dueDate: '2026-12-10',
  },
  {
    id: 'g2',
    name: 'New bike',
    icon: 'bike',
    savedCents: 18000,
    targetCents: 120000,
    dueDate: '2027-05-08',
  },
];

@Component({
  imports: [GoalList],
  template: `<ft-goal-list [goals]="goals()" (open)="opened.push($event)" />`,
})
class Host {
  readonly goals = signal<readonly GoalView[]>(GOALS);
  readonly opened: string[] = [];
}

describe('GoalList (goal rows of S01)', () => {
  const render = async (lang: AppLang) => {
    TestBed.configureTestingModule({
      imports: [
        Host,
        TranslocoTestingModule.forRoot({ langs: { de, en }, translocoConfig, preloadLangs: true }),
      ],
      providers: [
        provideIcuTranspiler(),
        provideFinTrackIcons(),
        { provide: CLOCK, useValue: () => new Date(NOW) },
      ],
    });
    const language = TestBed.inject(LanguageService);
    language.use(lang);
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const rows = () => [...element.querySelectorAll('pn-list-row')];
    return { fixture, host: fixture.componentInstance, element, language, rows };
  };

  afterEach(() => document.documentElement.setAttribute('lang', 'en'));

  it('is a Pane list with one Pane list row per goal', async () => {
    const { element, rows } = await render('en');
    expect(element.querySelector('pn-list [role="list"]')).not.toBeNull();
    expect(rows()).toHaveLength(2);
    expect(rows().every((row) => row.getAttribute('role') === 'listitem')).toBe(true);
  });

  it('makes every row a navigating button with a chevron', async () => {
    const { rows } = await render('en');
    for (const row of rows()) {
      const button = row.querySelector('button.pn-row');
      expect(button).not.toBeNull();
      expect(row.querySelector('.pn-row-chev')).not.toBeNull();
    }
  });

  it('emits the id of the goal when a row is clicked', async () => {
    const { rows, host } = await render('en');
    rows()[1]!.querySelector('button')!.click();
    expect(host.opened).toEqual(['g2']);
  });

  it.each<[AppLang, string, string, string, string]>([
    ['en', 'Car insurance', '10 December · 2 days left', '€495.00 of €540.00', '91%'],
    [
      'de',
      'Car insurance',
      '10. Dezember · noch 2 Tage',
      `495,00${NBSP}€ von 540,00${NBSP}€`,
      `91${NBSP}%`,
    ],
  ])('%s: name, date, due, amount of target and percent', async (lang, name, due, amounts, pct) => {
    const { rows } = await render(lang);
    const row = rows()[0]!;
    expect(row.querySelector('.pn-row-title')?.textContent?.trim()).toBe(name);
    expect(row.querySelector('.ft-goal-due')?.textContent?.trim()).toBe(due);
    expect(row.querySelector('.ft-goal-amounts')?.textContent?.trim()).toBe(amounts);
    expect(row.querySelector('.pn-row-value')?.textContent?.trim()).toBe(pct);
  });

  it('shows the goal icon in the row tile', async () => {
    const { rows } = await render('en');
    expect(rows()[0]!.querySelector('.pn-row-icon svg path')?.getAttribute('d')).toContain(
      'M19 17h2',
    );
  });

  it('has a progress bar with a label in every row', async () => {
    const { rows } = await render('en');
    const bar = rows()[1]!.querySelector('pn-progress-bar')!;
    expect(bar.getAttribute('aria-label')).toBe('Progress of New bike');
    expect(bar.getAttribute('aria-valuenow')).toBe('0.15');
  });

  it('shows nothing for no goals', async () => {
    const { rows, host, fixture } = await render('en');
    host.goals.set([]);
    await fixture.whenStable();
    expect(rows()).toHaveLength(0);
  });
});
