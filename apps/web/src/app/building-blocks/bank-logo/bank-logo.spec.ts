import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PnList, PnListRow } from '@manni2805/pane';
import { BankLogo, type BankLogoSize, type BankLogoView, bankInitials } from './bank-logo';

/** A synthetic 1×1 PNG; tests never use real bank logos (CLAUDE.md). */
const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** What a CSS value with Pane tokens computes to, for comparing computed styles. */
function resolved(property: string, value: string): string {
  const probe = document.createElement('div');
  probe.style.setProperty(property, value);
  document.body.append(probe);
  const result = getComputedStyle(probe).getPropertyValue(property);
  probe.remove();
  return result;
}

@Component({
  imports: [BankLogo, PnList, PnListRow],
  template: `
    <ft-bank-logo [bank]="bank()" [size]="size()" [decorative]="decorative()" />
    <pn-list>
      <pn-list-row title="Rainy-day fund" subtitle="Musterbank Nord">
        <ft-bank-logo pnIcon [bank]="bank()" />
      </pn-list-row>
    </pn-list>
  `,
})
class Host {
  readonly bank = signal<BankLogoView>({ name: 'Musterbank Nord' });
  readonly size = signal<BankLogoSize>('row');
  readonly decorative = signal(true);
}

describe('bankInitials', () => {
  it.each([
    ['Musterbank Nord', 'MN'],
    ['Beispielkasse', 'B'],
    ['XYZ', 'X'],
    ['erste  fiktive   Volksbank', 'EF'],
    ['  Testbank ', 'T'],
    ['Ökobank Süd', 'ÖS'],
    ['', ''],
  ])('takes up to two initials of %j → %j, as Pane’s Avatar does', (name, initials) => {
    expect(bankInitials(name)).toBe(initials);
  });

  it('counts code points, not UTF-16 units', () => {
    expect(bankInitials('𝔄bc Bank')).toBe('𝔄B');
  });
});

describe('BankLogo', () => {
  const render = async (change: (host: Host) => void = () => undefined) => {
    TestBed.configureTestingModule({ imports: [Host] });
    const fixture = TestBed.createComponent(Host);
    change(fixture.componentInstance);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const logo = () => element.querySelector<HTMLElement>('ft-bank-logo')!;
    const inRow = () => element.querySelector<HTMLElement>('pn-list-row ft-bank-logo')!;
    return { fixture, host: fixture.componentInstance, element, logo, inRow };
  };

  describe('without a logo', () => {
    it('shows the initials of the bank', async () => {
      const { logo } = await render();
      expect(logo().querySelector('img')).toBeNull();
      expect(logo().textContent?.trim()).toBe('MN');
    });

    it('also for a null logo URL', async () => {
      const { logo } = await render((host) =>
        host.bank.set({ name: 'Beispielkasse', logoUrl: null }),
      );
      expect(logo().querySelector('img')).toBeNull();
      expect(logo().textContent?.trim()).toBe('B');
    });

    it('sets the initials on neutral tokens, not on the accent (S06)', async () => {
      const { logo } = await render();
      const style = getComputedStyle(logo());
      expect(style.backgroundColor).toBe(resolved('background-color', 'var(--surface-2)'));
      expect(style.color).toBe(resolved('color', 'var(--ink)'));
      expect(style.backgroundColor).not.toBe(resolved('background-color', 'var(--accent-tint)'));
    });
  });

  describe('with the household’s own logo', () => {
    it('shows the square image instead of the initials', async () => {
      const { logo } = await render((host) =>
        host.bank.set({ name: 'Musterbank Nord', logoUrl: PIXEL }),
      );
      const image = logo().querySelector('img')!;
      expect(image.getAttribute('src')).toBe(PIXEL);
      expect(logo().textContent?.trim()).toBe('');
    });

    it('accepts the API URL of the logo (same origin, img-src self)', async () => {
      const url = '/api/households/h-1/bank-logos/musterbank';
      const { logo } = await render((host) =>
        host.bank.set({ name: 'Musterbank Nord', logoUrl: url }),
      );
      expect(logo().querySelector('img')?.getAttribute('src')).toBe(url);
    });

    it('falls back to the initials when the image does not load', async () => {
      const { logo, fixture } = await render((host) =>
        host.bank.set({ name: 'Musterbank Nord', logoUrl: '/api/missing.png' }),
      );
      logo().querySelector('img')!.dispatchEvent(new Event('error'));
      await fixture.whenStable();
      expect(logo().querySelector('img')).toBeNull();
      expect(logo().textContent?.trim()).toBe('MN');
    });

    it('tries again when the logo changes (e.g. after an upload)', async () => {
      const { logo, fixture, host } = await render((h) =>
        h.bank.set({ name: 'Musterbank Nord', logoUrl: '/api/missing.png' }),
      );
      logo().querySelector('img')!.dispatchEvent(new Event('error'));
      await fixture.whenStable();
      host.bank.set({ name: 'Musterbank Nord', logoUrl: PIXEL });
      await fixture.whenStable();
      expect(logo().querySelector('img')?.getAttribute('src')).toBe(PIXEL);
    });
  });

  describe('accessibility', () => {
    it('is decorative by default: the row names the bank (S06, S09, S17)', async () => {
      const { logo } = await render((host) =>
        host.bank.set({ name: 'Musterbank Nord', logoUrl: PIXEL }),
      );
      expect(logo().getAttribute('aria-hidden')).toBe('true');
      expect(logo().getAttribute('role')).toBeNull();
      expect(logo().getAttribute('aria-label')).toBeNull();
      expect(logo().querySelector('img')?.getAttribute('alt')).toBe('');
    });

    it('is an image named after the bank when it stands alone', async () => {
      const { logo } = await render((host) => host.decorative.set(false));
      expect(logo().getAttribute('role')).toBe('img');
      expect(logo().getAttribute('aria-label')).toBe('Musterbank Nord');
      expect(logo().getAttribute('aria-hidden')).toBeNull();
      // The initials are not read letter by letter in addition to the name.
      expect(logo().querySelector('[aria-hidden="true"]')?.textContent?.trim()).toBe('MN');
    });

    it('names a labelled logo image only once, through the host', async () => {
      const { logo } = await render((host) => {
        host.decorative.set(false);
        host.bank.set({ name: 'Musterbank Nord', logoUrl: PIXEL });
      });
      expect(logo().getAttribute('aria-label')).toBe('Musterbank Nord');
      expect(logo().querySelector('img')?.getAttribute('alt')).toBe('');
    });
  });

  describe('sizes', () => {
    it('fills the [pnIcon] tile of a list row by default', async () => {
      const { inRow } = await render();
      expect(inRow().parentElement?.classList).toContain('pn-row-icon');
      expect(inRow().classList).toContain('ft-bank-logo');
      expect(inRow().classList).not.toContain('ft-bank-logo-lg');
      const style = getComputedStyle(inRow());
      expect(style.width).toBe('100%');
      expect(style.height).toBe('100%');
      expect(style.borderRadius).toBe(resolved('border-radius', 'var(--radius-xs)'));
    });

    it('is a large square for the logo sheet (B27)', async () => {
      const { logo } = await render((host) => host.size.set('lg'));
      expect(logo().classList).toContain('ft-bank-logo-lg');
      const style = getComputedStyle(logo());
      expect(style.width).toBe(resolved('width', 'var(--size-avatar-lg)'));
      expect(style.height).toBe(resolved('height', 'var(--size-avatar-lg)'));
    });
  });
});
