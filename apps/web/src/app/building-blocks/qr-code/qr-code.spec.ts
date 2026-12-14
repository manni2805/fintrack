import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import decodeQR from 'qr/decode.js';
import { provideTestApp, settle, textOf } from '../../../testing/test-app';
import { QR_MATRIX, QrCode } from './qr-code';

const URI =
  'otpauth://totp/FinTrack:user%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=FinTrack&algorithm=SHA1&digits=6&period=30';

@Component({
  imports: [QrCode],
  template: `<ft-qr-code [text]="text()" label="QR code for your authenticator app" />`,
})
class Host {
  readonly text = signal(URI);
}

/** Draws the SVG's path into pixels and reads it as an authenticator app would. */
function scan(svg: SVGElement): string {
  const size = Number(svg.getAttribute('viewBox')!.split(' ')[2]);
  const scale = 4;
  const side = size * scale;
  const data = new Uint8Array(side * side * 4).fill(255);
  const path = svg.querySelector('path')!.getAttribute('d')!;
  for (const [, x, y, width] of path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    for (let row = Number(y) * scale; row < (Number(y) + 1) * scale; row++) {
      const start = (row * side + Number(x) * scale) * 4;
      for (let i = 0; i < Number(width) * scale; i++)
        data.fill(0, start + i * 4, start + i * 4 + 3);
    }
  }
  return decodeQR({ width: side, height: side, data });
}

describe('ft-qr-code', () => {
  async function render(providers: unknown[] = []) {
    TestBed.configureTestingModule({ providers: [provideTestApp(), ...(providers as never[])] });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).querySelector('svg, p')).not.toBeNull();
    });
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }

  it('draws a code that a scanner reads as the given text', async () => {
    const { root } = await render();
    expect(scan(root.querySelector('svg')!)).toBe(URI);
  });

  it('follows a new text', async () => {
    const { fixture, root } = await render();
    fixture.componentInstance.text.set('second');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(scan(root.querySelector('svg')!)).toBe('second');
    });
  });

  it('is an image with a name, black on white whatever the theme, with a quiet zone of 4', async () => {
    const { root } = await render();
    const svg = root.querySelector('svg')!;
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toBe('QR code for your authenticator app');
    expect(svg.querySelector('rect')?.getAttribute('fill')).toBe('#ffffff');
    expect(svg.querySelector('path')?.getAttribute('fill')).toBe('#000000');
    const columns = [
      ...svg
        .querySelector('path')!
        .getAttribute('d')!
        .matchAll(/M(\d+) (\d+)/g),
    ];
    expect(Math.min(...columns.map(([, x]) => Number(x)))).toBe(4);
    expect(Math.min(...columns.map(([, , y]) => Number(y)))).toBe(4);
  });

  it('puts the text nowhere into the markup and uses no inline style', async () => {
    const { root } = await render();
    expect(root.innerHTML).not.toContain('JBSWY3DP');
    expect(root.querySelector('[style]')).toBeNull();
  });

  it('says so when the library cannot be loaded', async () => {
    const { root } = await render([
      { provide: QR_MATRIX, useValue: () => Promise.reject(new Error('offline')) },
    ]);
    await settle();
    expect(root.querySelector('svg')).toBeNull();
    expect(textOf(root)).toBe('The QR code can’t be shown. Enter the key by hand instead.');
  });
});
