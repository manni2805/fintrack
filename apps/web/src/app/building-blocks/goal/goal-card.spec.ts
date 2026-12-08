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
import { GoalCard } from './goal-card';
import type { GoalView } from './goal-view';

const NBSP = ' ';

/** "Now" in every test: Tuesday, 8 December 2026. */
const NOW = new Date(2026, 11, 8, 10, 30);

const HOLIDAY: GoalView = {
  id: 'g1',
  name: 'Holiday Portugal',
  icon: 'plane',
  savedCents: 25000,
  targetCents: 40000,
  dueDate: '2026-12-23',
};

@Component({
  imports: [GoalCard],
  template: `<ft-goal-card
    [goal]="goal()"
    [tags]="tags()"
    [level]="level()"
    (open)="opened.push($event)"
  />`,
})
class Host {
  readonly goal = signal<GoalView>(HOLIDAY);
  readonly tags = signal<readonly string[]>([]);
  readonly level = signal<2 | 3 | 4 | 5 | 6>(2);
  readonly opened: string[] = [];
}

describe('GoalCard', () => {
  const render = async (lang: AppLang, change: (host: Host) => void = () => undefined) => {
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
    change(fixture.componentInstance);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const text = (selector: string) => element.querySelector(selector)?.textContent?.trim();
    return { fixture, host: fixture.componentInstance, element, language, text };
  };

  afterEach(() => document.documentElement.setAttribute('lang', 'en'));

  it('is a Pane card with the goal icon (decorative) and the name', async () => {
    const { element } = await render('en');
    const card = element.querySelector('pn-card');
    expect(card).not.toBeNull();
    const icon = card!.querySelector('svg');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.querySelector('path')?.getAttribute('d')).toContain('M17.8 19.2');
    expect(card!.querySelector('button')?.textContent?.trim()).toBe('Holiday Portugal');
  });

  it('names the goal in a level-2 heading by default', async () => {
    const { element } = await render('en');
    const heading = element.querySelector('[role="heading"]');
    expect(heading?.getAttribute('aria-level')).toBe('2');
    expect(heading?.textContent?.trim()).toBe('Holiday Portugal');
  });

  it('takes another heading level', async () => {
    const { element } = await render('en', (host) => host.level.set(3));
    expect(element.querySelector('[role="heading"]')?.getAttribute('aria-level')).toBe('3');
  });

  it('opens the goal with a native button (click, Enter, Space)', async () => {
    const { element, host } = await render('en');
    const button = element.querySelector('button')!;
    expect(button.type).toBe('button');
    button.click();
    expect(host.opened).toEqual(['g1']);
  });

  it.each<[AppLang, string | null, string]>([
    ['en', '2026-12-23', '23 December · 15 days left'],
    ['de', '2026-12-23', '23. Dezember · noch 15 Tage'],
    ['en', '2027-12-23', '23 December 2027 · 12 months left'],
    ['en', '2026-12-05', '5 December · due 3 days ago'],
    ['en', null, 'No target date'],
    ['de', null, 'Kein Zieldatum'],
  ])('%s: due date %s → %j', async (lang, dueDate, line) => {
    const { text } = await render(lang, (host) => host.goal.set({ ...HOLIDAY, dueDate }));
    expect(text('.ft-goal-due')).toBe(line);
  });

  it.each<[AppLang, string, string]>([
    ['en', '€250.00 of €400.00', '62%'],
    ['de', `250,00${NBSP}€ von 400,00${NBSP}€`, `62${NBSP}%`],
  ])('%s: shows the amount of the target and the percent', async (lang, amounts, percent) => {
    const { text } = await render(lang);
    expect(text('.ft-goal-amounts')).toBe(amounts);
    expect(text('.ft-goal-percent')).toBe(percent);
  });

  it.each<[AppLang, string]>([
    ['en', 'Progress of Holiday Portugal'],
    ['de', 'Fortschritt von Holiday Portugal'],
  ])('%s: has a progress bar with a label', async (lang, label) => {
    const { element } = await render(lang);
    const bar = element.querySelector('pn-progress-bar')!;
    expect(bar.getAttribute('role')).toBe('progressbar');
    expect(bar.getAttribute('aria-label')).toBe(label);
    expect(bar.getAttribute('aria-valuenow')).toBe('0.625');
    expect(bar.getAttribute('aria-valuemax')).toBe('1');
  });

  it('shows 100 % only once the goal is reached', async () => {
    const { text, host, fixture } = await render('en', (h) =>
      h.goal.set({ ...HOLIDAY, savedCents: 39999 }),
    );
    expect(text('.ft-goal-percent')).toBe('99%');
    host.goal.set({ ...HOLIDAY, savedCents: 40000 });
    await fixture.whenStable();
    expect(text('.ft-goal-percent')).toBe('100%');
  });

  it('keeps the bar full above the target', async () => {
    const { element, text } = await render('en', (h) =>
      h.goal.set({ ...HOLIDAY, savedCents: 50000 }),
    );
    expect(element.querySelector('pn-progress-bar')!.getAttribute('aria-valuenow')).toBe('1');
    expect(text('.ft-goal-percent')).toBe('125%');
  });

  it('shows repeat and savings rates as neutral badges', async () => {
    const { element } = await render('en', (h) => h.tags.set(['Yearly', '€45.00 monthly']));
    const badges = [...element.querySelectorAll('pn-badge')];
    expect(badges.map((badge) => badge.textContent?.trim())).toEqual(['Yearly', '€45.00 monthly']);
    // Neutral: Pane's plain badge, without a tone class and without a status icon.
    for (const badge of badges) {
      expect([...badge.classList]).toEqual(['pn-badge']);
      expect(badge.querySelector('svg')).toBeNull();
    }
  });

  it('shows no badge row without tags', async () => {
    const { element } = await render('en');
    expect(element.querySelector('pn-badge')).toBeNull();
  });

  it('follows a language switch', async () => {
    const { text, language, fixture } = await render('en');
    language.use('de');
    await fixture.whenStable();
    expect(text('.ft-goal-due')).toBe('23. Dezember · noch 15 Tage');
    expect(text('.ft-goal-amounts')).toBe(`250,00${NBSP}€ von 400,00${NBSP}€`);
  });

  it('never translates the name of the goal', async () => {
    const { element } = await render('de', (h) => h.goal.set({ ...HOLIDAY, name: 'Save' }));
    expect(element.querySelector('button')?.textContent?.trim()).toBe('Save');
  });
});
