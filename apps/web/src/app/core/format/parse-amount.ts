/**
 * The largest amount FinTrack accepts as input: €999,999,999.99. Far above any savings goal or
 * account balance of a household, far below `Number.MAX_SAFE_INTEGER`, so sums of many amounts
 * stay exact integers.
 *
 * TODO(first API that validates amounts): move this constant to `packages/shared`, so the API's DTO
 * validation and the web app use the same limit.
 */
export const MAX_AMOUNT_CENTS = 99_999_999_999;

/** Digits, then optionally the last separator and one or two decimals. */
const DECIMAL_PART = /^(.*)[.,](\d{1,2})$/;
/** A whole-euro part: plain digits, or groups of three after the first, all with the same separator. */
const PLAIN = /^\d+$/;
const GROUPED = /^[1-9]\d{0,2}(?:([.,])\d{3})(?:\1\d{3})*$/;

/**
 * Parses a typed amount to integer cents, in both languages: `1.234,5`, `1234,50`, `1234.5` and
 * `1,234.56` all work. The last separator is the decimal separator when one or two digits follow
 * it; otherwise every separator groups thousands (`1.234` is €1,234.00). Works on the digits as
 * text, never with floating-point numbers.
 *
 * Returns `null` for anything else: empty input, letters, signs (negative amounts), currency
 * signs, inner spaces, more than two decimals, inconsistent grouping and amounts above
 * {@link MAX_AMOUNT_CENTS}. Zero is a valid amount; whether a field accepts it is the field's rule.
 */
export function parseAmountToCents(input: string): number | null {
  const text = input.trim();
  const decimal = DECIMAL_PART.exec(text);
  const [, whole = text, decimals = ''] = decimal ?? [];
  const fraction = decimals.padEnd(2, '0');

  let digits: string;
  if (whole === '' && decimal) {
    digits = '0';
  } else if (PLAIN.test(whole)) {
    digits = whole;
  } else {
    const [, separator] = GROUPED.exec(whole) ?? [];
    // A grouping separator equal to the decimal separator (`1.234.5`) is ambiguous.
    if (!separator || (decimal && text[whole.length] === separator)) return null;
    digits = whole.replaceAll(separator, '');
  }

  const cents = `${digits.replace(/^0+(?=\d)/, '')}${fraction}`;
  // Compare as text first, so huge inputs never become imprecise numbers.
  const max = String(MAX_AMOUNT_CENTS);
  if (cents.length > max.length || (cents.length === max.length && cents > max)) return null;
  return Number(cents);
}
