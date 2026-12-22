import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DEFAULT_PAGE_VIEWS, type ExemptionYearDetail } from '@fintrack/shared';
import { orderInfo, withOrders, yearInfo } from '../../../testing/exemption';
import { click, provideTestApp, textOf } from '../../../testing/test-app';
import { LanguageService } from '../../i18n/language.service';
import { ExemptionYear } from './exemption-year';

const YEAR = withOrders(yearInfo(2026), [
  orderInfo({ bankKey: 'ing', amountCents: 50_000, usedCents: 41_185 }),
  orderInfo({ bankKey: 'trade-republic', amountCents: 30_000, usedCents: 12_995 }),
]);

/** What the page is asked to do. */
const done: unknown[] = [];

@Component({
  imports: [ExemptionYear],
  template: `<ft-exemption-year
    [year]="year()"
    [visible]="visible"
    (openOrder)="done.push($event)"
    (addOrder)="done.push('add')"
  />`,
})
class Host {
  readonly done = done;
  readonly visible = DEFAULT_PAGE_VIEWS.exemption;
  readonly year = signal<ExemptionYearDetail>(YEAR);
}

describe('ft-exemption-year', () => {
  beforeEach(() => done.splice(0));
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), ...provideTestApp()],
    }),
  );

  async function show(year: ExemptionYearDetail, language: 'de' | 'en' = 'en') {
    TestBed.inject(LanguageService).useAccountLanguage(language);
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.year.set(year);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }
  const section = (root: HTMLElement, title: string) => {
    const found = [...root.querySelectorAll('section')].find(
      (one) => textOf(one.querySelector('h2')) === title,
    );
    if (!found) throw new Error(`no section ${title}`);
    return found;
  };
  const shares = (root: HTMLElement) =>
    [...root.querySelectorAll('.pn-share-row')].map((row) =>
      ['.pn-share-name', '.pn-share-value', '.pn-share-pct'].map((part) =>
        textOf(row.querySelector(part)),
      ),
    );
  const stats = (root: HTMLElement) =>
    [...root.querySelectorAll('pn-stat')].map((stat) =>
      ['.pn-stat-label', '.pn-stat-value', '.pn-stat-hint'].map((part) =>
        textOf(stat.querySelector(part)),
      ),
    );

  describe('Distribution', () => {
    it('shows how the allowance is split among the banks, and what is still free', async () => {
      const distribution = section(await show(YEAR), 'Distribution');
      expect(textOf(distribution)).toContain('€800.00');
      expect(textOf(distribution)).toContain('of €1,000.00 distributed');
      expect(shares(distribution)).toEqual([
        ['ING', '€500.00', '50%'],
        ['Trade Republic', '€300.00', '30%'],
        ['Still free', '€200.00', '20%'],
      ]);
      expect(distribution.querySelectorAll('.pn-share-seg.pn-chart-muted')).toHaveLength(1);
      expect(distribution.querySelector('pn-share-bar')?.getAttribute('aria-label')).toBe(
        'Distribution of the allowance 2026',
      );
    });

    it('has no free part when everything is distributed, also to an own bank', async () => {
      const root = await show(
        withOrders(yearInfo(2026), [
          orderInfo({ bankName: 'Bank am Platz', amountCents: 100_000 }),
        ]),
      );
      expect(shares(root)).toEqual([['Bank am Platz', '€1,000.00', '100%']]);
    });

    it('takes the sums of the API as they are', async () => {
      const root = await show({ ...YEAR, distributedCents: 90_000, allowanceCents: 160_200 });
      expect(textOf(section(root, 'Distribution'))).toContain('of €1,602.00 distributed');
      expect(shares(root).at(-1)?.slice(0, 2)).toEqual(['Still free', '€702.00']);
    });
  });

  describe('Usage', () => {
    it('shows what is used and left of the allowance, and the share', async () => {
      const root = await show(YEAR);
      expect(stats(section(root, 'Usage'))).toEqual([
        ['Used', '€541.80', 'of €1,000.00'],
        ['Remaining', '€458.20', 'of the allowance'],
        ['Share', '54%', 'of the allowance'],
      ]);
    });

    it('rounds the share down, so that 100% means everything', async () => {
      const year = { ...YEAR, usedCents: 99_999 };
      expect(stats(await show(year))[2]?.[1]).toBe('99%');
    });
  });

  describe('Orders', () => {
    const rows = (root: HTMLElement) =>
      [...section(root, 'Orders').querySelectorAll<HTMLElement>('pn-list-row')].map((row) => ({
        bank: textOf(row.querySelector('.pn-row-title')),
        used: textOf(row.querySelector('.ft-exemption-used')),
        badge: textOf(row.querySelector('pn-badge')),
        initials: textOf(row.querySelector('pn-avatar')),
      }));

    it('lists the banks with what is used', async () => {
      const root = await show(YEAR);
      expect(rows(root)).toEqual([
        { bank: 'ING', used: '€411.85 of €500.00', badge: 'Almost used up', initials: 'I' },
        { bank: 'Trade Republic', used: '€129.95 of €300.00', badge: '', initials: 'TR' },
      ]);
    });

    it('opens an order, and adds one', async () => {
      const root = await show(YEAR);
      section(root, 'Orders').querySelector<HTMLElement>('pn-list-row button')?.click();
      expect(done).toEqual([YEAR.orders[0]]);
      click(root, 'Add order');
      expect(done.at(-1)).toBe('add');
    });

    it.each([
      [39_999, ''],
      [40_000, 'Almost used up'],
      [49_999, 'Almost used up'],
      [50_000, 'Used up'],
    ])('marks an order of 50000 cents with %i used: %j', async (usedCents, badge) => {
      const root = await show(withOrders(yearInfo(2026), [orderInfo({ usedCents })]));
      expect(rows(root)[0]?.badge).toBe(badge);
    });
  });

  it('is there in German', async () => {
    const root = await show(YEAR, 'de');
    expect([...root.querySelectorAll('h2')].map(textOf).slice(0, 2)).toEqual([
      'Verteilung',
      'Nutzung',
    ]);
    expect(shares(root).at(-1)).toEqual(['Noch frei', '200,00 €', '20 %']);
  });
});
