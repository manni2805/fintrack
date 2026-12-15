import { MAX_AMOUNT_CENTS } from '@fintrack/shared';
import { parseAmountToCents, parseSignedAmountToCents } from './parse-amount';

describe('parseAmountToCents', () => {
  describe('accepts the input formats of both languages (i18n.md → Formats)', () => {
    it.each([
      // The three forms named in the specification.
      ['1.234,5', 123450],
      ['1234,50', 123450],
      ['1234.5', 123450],
      // German and English grouping with decimals.
      ['1.234,56', 123456],
      ['1,234.56', 123456],
      ['1.234.567,89', 123456789],
      ['1,234,567.89', 123456789],
      // Whole euros.
      ['0', 0],
      ['7', 700],
      ['45', 4500],
      ['1234', 123400],
      // The last separator followed by three digits groups thousands.
      ['1.234', 123400],
      ['1,234', 123400],
      ['12.345.678', 1234567800],
      // One or two decimals.
      ['0,5', 50],
      ['0.05', 5],
      ['0,01', 1],
      ['45,00', 4500],
      ['19.99', 1999],
      [',5', 50],
      ['.99', 99],
      // Whitespace around the input is ignored.
      ['  12,30 ', 1230],
      [' 12,30\t', 1230],
      // Amounts that floating-point arithmetic gets wrong (0.29 * 100 = 28.999999999999996).
      ['0,29', 29],
      ['1.005,57', 100557],
      ['4.35', 435],
      ['8,20', 820],
    ])('%j → %i cents', (input, cents) => {
      expect(parseAmountToCents(input)).toBe(cents);
    });
  });

  describe('accepts the maximum', () => {
    it.each([
      ['999.999.999,99', MAX_AMOUNT_CENTS],
      ['999,999,999.99', MAX_AMOUNT_CENTS],
      ['999999999,99', MAX_AMOUNT_CENTS],
    ])('%j → %i cents', (input, cents) => {
      expect(parseAmountToCents(input)).toBe(cents);
    });
  });

  describe('rejects', () => {
    it.each([
      ['empty input', ''],
      ['only whitespace', '   '],
      ['only a separator', ','],
      ['letters', 'abc'],
      ['digits with letters', '12a'],
      ['an exponent', '1e3'],
      ['a currency sign', '12 €'],
      ['a euro prefix', '€12'],
      ['inner whitespace', '1 234,50'],
      ['a negative amount', '-5'],
      ['a negative amount with a typographic minus', '−5'],
      ['a plus sign', '+5'],
      ['more than two decimals', '1,2345'],
      ['more than two decimals after grouping', '1.234,567'],
      ['three decimals that cannot be a group', '1234,567'],
      ['a trailing separator', '12,'],
      ['two separators in a row', '1,,5'],
      ['mixed grouping separators', '1.234,567.89'],
      ['a group with too few digits', '1.23.456'],
      ['a group with too many digits', '1.2345.678'],
      ['a first group with more than three digits', '1234.567'],
      ['a first group with a leading zero', '0.123'],
      ['grouping and decimals with the same separator', '1.234.5'],
      ['decimals before grouping', '1,5.234'],
      ['more than the maximum', '1.000.000.000'],
      ['one cent more than the maximum', '1000000000,00'],
      ['a huge number', '9'.repeat(400)],
      ['Infinity', 'Infinity'],
      ['NaN', 'NaN'],
      ['full-width digits', '１２'],
      ['Arabic-Indic digits', '١٢'],
    ])('%s (%j)', (_, input) => {
      expect(parseAmountToCents(input)).toBeNull();
    });
  });
});

describe('parseSignedAmountToCents', () => {
  it.each([
    ['1.234,5', 123450],
    ['-1.234,5', -123450],
    ['−45.00', -4500],
    [' - 5 ', -500],
    ['-999.999.999,99', -MAX_AMOUNT_CENTS],
  ])('%j → %i cents', (input, cents) => {
    expect(parseSignedAmountToCents(input)).toBe(cents);
  });

  it('never returns a negative zero', () => {
    expect(Object.is(parseSignedAmountToCents('-0'), 0)).toBe(true);
  });

  it.each(['', '-', '--5', '+5', '5-', '-€5', '-1.000.000.000'])('rejects %j', (input) => {
    expect(parseSignedAmountToCents(input)).toBeNull();
  });
});
