/**
 * A bank as its logo tile shows it. A view model of the web app; the API slices will bring the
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

/**
 * Up to two initials: the first character of the first two words, upper case – the same rule as
 * Pane's `Avatar`. Characters are counted as code points.
 *
 * The `BankLogo` of the specification (S06, S07, S09, S17, B09, B27) is Pane's square avatar
 * (`pn-avatar shape="square"`, Pane 0.3.0): the own logo, or the initials on `surface-2` when there
 * is none or it does not load; in the `[pnIcon]` slot of a list row it fills the tile, `size="lg"`
 * is the large logo of B27. In a row it is decorative, because the row names the bank: give it the
 * initials and no `name`. Standing alone it is an image named after the bank: give it the `name`.
 *
 * ```html
 * <pn-list-row [title]="account.name" [subtitle]="bank.name" (click)="open(account.id)">
 *   <pn-avatar pnIcon shape="square" [initials]="initials(bank.name)" [src]="bank.logoUrl ?? undefined" />
 * </pn-list-row>
 * <pn-avatar shape="square" size="lg" [name]="bank.name" [src]="bank.logoUrl ?? undefined" />
 * ```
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
