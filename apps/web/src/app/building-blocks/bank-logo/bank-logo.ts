import {
  ChangeDetectionStrategy,
  Component,
  booleanAttribute,
  computed,
  input,
  linkedSignal,
} from '@angular/core';

/**
 * A bank as the logo tile shows it. A view model of the web app; the API slices will bring the
 * account and bank types.
 */
export interface BankLogoView {
  /** The bank's name as the app shows it: from the bank catalogue or an own bank (`bank_name`). */
  name: string;
  /**
   * The household's own logo, if there is one (`bank_logo`: a 128 px PNG re-encoded by the
   * server): its same-origin API URL `/api/households/:hid/bank-logos/:bankKey` or a `blob:` URL.
   * Without it the tile shows the initials. FinTrack bundles no bank logos.
   */
  logoUrl?: string | null;
}

/** `row` fills the `[pnIcon]` tile of a `pn-list-row`; `lg` is the large logo of B27. */
export type BankLogoSize = 'row' | 'lg';

/**
 * Up to two initials: the first character of the first two words, upper case – the same rule as
 * Pane's `Avatar`. Characters are counted as code points.
 */
export function bankInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0] ?? '')
    .join('')
    .toUpperCase();
}

/**
 * The `BankLogo` of the specification (S06, S07, S09, S17, B09, B27): a square tile with the
 * household's own logo of a bank, or the bank's initials on neutral tokens when there is none or it
 * does not load. Logo order: own logo → initials; no bank logos are bundled with FinTrack.
 *
 * In a list row it goes into the `[pnIcon]` slot and fills Pane's tile (`pn-avatar` is only for
 * people). It is decorative by default, because the row names the bank; `[decorative]="false"`
 * makes it an image named after the bank where it stands alone.
 *
 * ```html
 * <pn-list-row [title]="account.name" [subtitle]="bank.name" (click)="open(account.id)">
 *   <ft-bank-logo pnIcon [bank]="bank" />
 * </pn-list-row>
 * <ft-bank-logo size="lg" [bank]="bank" />
 * ```
 */
@Component({
  selector: 'ft-bank-logo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class]': 'classes()',
    '[attr.role]': 'decorative() ? null : "img"',
    '[attr.aria-label]': 'decorative() ? null : bank().name',
    '[attr.aria-hidden]': 'decorative() ? "true" : null',
  },
  template: `
    @if (src(); as url) {
      <img class="ft-bank-logo-image" [src]="url" alt="" (error)="failed.set(true)" />
    } @else {
      <span [class]="initialsClass()" aria-hidden="true">{{ initials() }}</span>
    }
  `,
})
export class BankLogo {
  readonly bank = input.required<BankLogoView>();
  readonly size = input<BankLogoSize>('row');
  /** Hidden from screen readers (default) or an image named after the bank. */
  readonly decorative = input(true, { transform: booleanAttribute });

  /** The current logo did not load; reset when the logo changes. */
  protected readonly failed = linkedSignal({
    source: () => this.bank().logoUrl,
    computation: () => false,
  });

  protected readonly src = computed(() => (this.failed() ? null : this.bank().logoUrl || null));
  protected readonly initials = computed(() => bankInitials(this.bank().name));
  protected readonly classes = computed(() =>
    this.size() === 'lg' ? 'ft-bank-logo ft-bank-logo-lg' : 'ft-bank-logo',
  );
  protected readonly initialsClass = computed(
    () => `ft-bank-logo-initials ${this.size() === 'lg' ? 't-title-2' : 't-footnote'}`,
  );
}
