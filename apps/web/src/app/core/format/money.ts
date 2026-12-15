/** Typographic minus sign; `Intl` uses the hyphen-minus. */
export const MINUS = '−';

/** `1.234,56 €` / `€1,234.56`; negative amounts with a typographic minus. */
export function formatMoney(cents: number, locale: string): string {
  if (!Number.isSafeInteger(cents)) {
    throw new RangeError(`An amount needs whole cents, got ${cents}`);
  }
  // Display only, no arithmetic: `cents / 100` is the double nearest to the exact amount, and Intl
  // rounds it to two decimals, which gives the exact text up to about €35 trillion.
  const text = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(
    cents / 100,
  );
  return text.replace('-', MINUS);
}
