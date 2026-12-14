import {
  ChangeDetectionStrategy,
  Component,
  InjectionToken,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

/** Light modules around the code that a scanner needs to find it (ISO/IEC 18004). */
const QUIET_ZONE = 4;

/**
 * Computes the modules of a QR code, `true` for dark, with the quiet zone around them. The library
 * is loaded with the first code, so it stays out of the initial bundle.
 */
export const QR_MATRIX = new InjectionToken<(text: string) => Promise<boolean[][]>>('QR_MATRIX', {
  providedIn: 'root',
  factory: () => async (text) =>
    (await import('qr')).default(text, 'raw', { ecc: 'medium', border: QUIET_ZONE }),
});

/** One SVG path for all dark modules: every run of them in a row is a rectangle of height 1. */
function pathOf(matrix: boolean[][]): string {
  let path = '';
  matrix.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      const start = x;
      while (row[x + 1]) x++;
      const width = x - start + 1;
      path += `M${start} ${y}h${width}v1h-${width}z`;
    }
  });
  return path;
}

/**
 * A QR code as inline SVG, computed in the browser: the text (a secret for B29 and A07) goes to no
 * service and into no attribute. Black on white with a quiet zone in light and dark mode, because
 * many scanners do not read light modules on a dark ground; the two colours are therefore fixed and
 * not Pane tokens. Always offer the content in another way too. If the library cannot be loaded, a
 * line says so.
 */
@Component({
  selector: 'ft-qr-code',
  imports: [TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ft-qr-code' },
  template: `
    <ng-container *transloco="let t">
      @if (code(); as code) {
        <svg
          role="img"
          shape-rendering="crispEdges"
          [attr.viewBox]="'0 0 ' + code.size + ' ' + code.size"
          [attr.aria-label]="label()"
        >
          <rect width="100%" height="100%" fill="#ffffff" />
          <path fill="#000000" [attr.d]="code.path" />
        </svg>
      } @else if (failed()) {
        <p class="t-footnote ft-muted">{{ t('mfa.setUp.qrFailed') }}</p>
      }
    </ng-container>
  `,
})
export class QrCode {
  readonly text = input.required<string>();
  /** The accessible name. */
  readonly label = input.required<string>();

  private readonly matrix = inject(QR_MATRIX);
  protected readonly code = signal<{ size: number; path: string } | null>(null);
  protected readonly failed = signal(false);

  constructor() {
    effect((onCleanup) => {
      const text = this.text();
      let current = true;
      onCleanup(() => (current = false));
      this.matrix(text).then(
        (matrix) => {
          if (!current) return;
          this.failed.set(false);
          this.code.set({ size: matrix.length, path: pathOf(matrix) });
        },
        () => {
          if (!current) return;
          this.code.set(null);
          this.failed.set(true);
        },
      );
    });
  }
}
