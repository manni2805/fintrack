/**
 * Up to two initials: the first character of the first two words, upper case – the same rule as
 * Pane's `Avatar`. Characters are counted as code points.
 *
 * The `BankLogo` of the specification (S06, S07, S09, S17, B27) is Pane's square avatar
 * (`pn-avatar shape="square"`, Pane 0.3.0): the household's own logo (`BanksService.logoOf()`), or the
 * initials on `surface-2` when there is none or it does not load; in the `[pnIcon]` slot of a list
 * row it fills the tile, `size="lg"` is the large logo of B27. In a row it is decorative, because the
 * row names the bank: give it the initials and no `name`. Standing alone it is an image named after
 * the bank: give it the `name`.
 *
 * ```html
 * <pn-list-row [title]="account.name" [subtitle]="bank.name" (click)="open(account.id)">
 *   <pn-avatar pnIcon shape="square" [initials]="initials(bank.name)" [src]="banks.logoOf(account.bankKey)" />
 * </pn-list-row>
 * <pn-avatar shape="square" size="lg" [name]="bank.name" [src]="banks.logoOf(bank.key)" />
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
