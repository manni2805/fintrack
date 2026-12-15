import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PnAvatar, PnList, PnListRow } from '@manni2805/pane';
import { type BankLogoView, bankInitials } from './bank-logo';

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

/** The bank logo as the pages use it: decorative in a list row, named where it stands alone. */
@Component({
  imports: [PnAvatar, PnList, PnListRow],
  template: `
    @let view = bank();
    <pn-list>
      <pn-list-row title="Rainy-day fund" [subtitle]="view.name">
        <pn-avatar
          pnIcon
          shape="square"
          [initials]="initials(view.name)"
          [src]="view.logoUrl ?? undefined"
        />
      </pn-list-row>
    </pn-list>
    <pn-avatar
      class="ft-alone"
      shape="square"
      size="lg"
      [name]="view.name"
      [src]="view.logoUrl ?? undefined"
    />
  `,
})
class Host {
  readonly bank = signal<BankLogoView>({ name: 'Musterbank Nord' });
  protected readonly initials = bankInitials;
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

describe('bank logo (pn-avatar shape="square")', () => {
  const render = async (change: (host: Host) => void = () => undefined) => {
    TestBed.configureTestingModule({ imports: [Host] });
    const fixture = TestBed.createComponent(Host);
    change(fixture.componentInstance);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const inRow = () => element.querySelector<HTMLElement>('pn-list-row pn-avatar')!;
    const alone = () => element.querySelector<HTMLElement>('pn-avatar.ft-alone')!;
    return { inRow, alone };
  };

  it('shows the same initials in a row and alone, on neutral tokens (S06)', async () => {
    const { inRow, alone } = await render();
    expect(inRow().textContent?.trim()).toBe('MN');
    expect(alone().textContent?.trim()).toBe('MN');
    const style = getComputedStyle(inRow());
    expect(style.backgroundColor).toBe(resolved('background-color', 'var(--surface-2)'));
    expect(style.borderRadius).toBe(resolved('border-radius', 'var(--radius-xs)'));
  });

  it('is decorative in a row, which names the bank, and fills its icon tile', async () => {
    const { inRow } = await render();
    expect(inRow().parentElement?.classList).toContain('pn-row-icon');
    expect(inRow().getAttribute('aria-hidden')).toBe('true');
    expect(inRow().getAttribute('aria-label')).toBeNull();
    expect(getComputedStyle(inRow()).width).toBe('100%');
  });

  it('is an image named after the bank where it stands alone (B27: large)', async () => {
    const { alone } = await render();
    expect(alone().getAttribute('role')).toBe('img');
    expect(alone().getAttribute('aria-label')).toBe('Musterbank Nord');
    expect(getComputedStyle(alone()).width).toBe(resolved('width', 'var(--size-avatar-lg)'));
  });

  it('shows the own logo whole instead of the initials', async () => {
    const { inRow } = await render((host) =>
      host.bank.set({ name: 'Musterbank Nord', logoUrl: PIXEL }),
    );
    const image = inRow().querySelector('img')!;
    expect(image.getAttribute('src')).toBe(PIXEL);
    expect(image.getAttribute('alt')).toBe('');
    expect(getComputedStyle(image).objectFit).toBe('contain');
    expect(inRow().textContent?.trim()).toBe('');
  });
});
