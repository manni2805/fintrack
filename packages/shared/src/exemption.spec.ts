import { describe, expect, it } from 'vitest';
import {
  EXEMPTION_ASSESSMENTS,
  EXEMPTION_FIRST_TAX_YEAR,
  EXEMPTION_TIME_ZONE,
  EXEMPTION_USAGE_FILTER_MAX_VALUES,
  EXEMPTION_USAGE_NOTE_MAX_LENGTH,
  EXEMPTION_USAGE_RESTORE_MINUTES,
  type ExemptionAllowanceInfo,
  PERSONS_PER_HOUSEHOLD,
  PERSON_NAME_MAX_LENGTH,
  assessmentOf,
  exemptionAllowanceCents,
  exemptionTaxYears,
  exemptionUsageDateError,
  exemptionUsedPercent,
  reachesExemptionNotice,
  isExemptionTaxYear,
} from './index.js';

/** The rows the migration seeds (data model: exemption_allowance). */
const ALLOWANCES: ExemptionAllowanceInfo[] = [
  { taxYear: 2009, singleCents: 80_100, jointCents: 160_200 },
  { taxYear: 2023, singleCents: 100_000, jointCents: 200_000 },
];

describe('tax exemption (E2)', () => {
  it('has the limits of the data model and ADR 0027', () => {
    expect({
      EXEMPTION_FIRST_TAX_YEAR,
      EXEMPTION_TIME_ZONE,
      PERSONS_PER_HOUSEHOLD,
      PERSON_NAME_MAX_LENGTH,
    }).toEqual({
      EXEMPTION_FIRST_TAX_YEAR: 2009,
      EXEMPTION_TIME_ZONE: 'Europe/Berlin',
      PERSONS_PER_HOUSEHOLD: 20,
      PERSON_NAME_MAX_LENGTH: 60,
    });
    expect(EXEMPTION_ASSESSMENTS).toEqual(['single', 'joint']);
  });

  describe('exemptionTaxYears', () => {
    it.each([
      ['in the middle of the year', '2026-06-15T12:00:00Z', 2026],
      ['on 30 September, late in the evening in Berlin', '2026-09-30T21:59:59Z', 2026],
      ['from 1 October in Berlin, still September in UTC', '2026-09-30T22:00:00Z', 2027],
      ['on 31 December', '2026-12-31T22:59:59Z', 2027],
      ['on 1 January in Berlin, still December in UTC', '2026-12-31T23:00:00Z', 2027],
      ['in January', '2027-01-15T12:00:00Z', 2027],
    ])('offers the years from 2009 %s', (_, now, max) => {
      expect(exemptionTaxYears(new Date(now))).toEqual({ min: 2009, max });
    });

    it('allows exactly the years of the range', () => {
      const now = new Date('2026-10-01T08:00:00Z');
      expect([2008, 2009, 2026, 2027, 2028].map((year) => isExemptionTaxYear(year, now))).toEqual([
        false,
        true,
        true,
        true,
        false,
      ]);
      expect(isExemptionTaxYear(2026.5, now)).toBe(false);
    });
  });

  describe('exemptionAllowanceCents', () => {
    it.each<[number, 'single' | 'joint', number]>([
      [2009, 'single', 80_100],
      [2022, 'joint', 160_200],
      [2023, 'single', 100_000],
      [2027, 'joint', 200_000],
    ])('takes the latest row up to %i (%s)', (taxYear, assessment, cents) => {
      expect(exemptionAllowanceCents(ALLOWANCES, taxYear, assessment)).toBe(cents);
    });

    it('does not depend on the order of the rows', () => {
      expect(exemptionAllowanceCents([...ALLOWANCES].reverse(), 2024, 'single')).toBe(100_000);
    });

    it('knows no allowance before the first row', () => {
      expect(exemptionAllowanceCents(ALLOWANCES, 2008, 'single')).toBeUndefined();
    });
  });

  it('has the limits of the usages', () => {
    expect({
      EXEMPTION_USAGE_FILTER_MAX_VALUES,
      EXEMPTION_USAGE_NOTE_MAX_LENGTH,
      EXEMPTION_USAGE_RESTORE_MINUTES,
    }).toEqual({
      EXEMPTION_USAGE_FILTER_MAX_VALUES: 100,
      EXEMPTION_USAGE_NOTE_MAX_LENGTH: 140,
      EXEMPTION_USAGE_RESTORE_MINUTES: 10,
    });
  });

  describe('exemptionUsageDateError', () => {
    // 31 December 2026, 23:30 in Berlin.
    const now = new Date('2026-12-31T22:30:00Z');
    it.each<[string, number, string | null]>([
      ['2026-01-01', 2026, null],
      ['2026-12-31', 2026, null],
      ['2025-12-31', 2026, 'USAGE_DATE_OUTSIDE_TAX_YEAR'],
      ['2027-01-01', 2026, 'USAGE_DATE_OUTSIDE_TAX_YEAR'],
      ['2027-01-01', 2027, 'DATE_IN_FUTURE'],
    ])('answers %s for the tax year %i with %s', (usageDate, taxYear, error) => {
      expect(exemptionUsageDateError(usageDate, taxYear, now)).toBe(error);
    });

    it('takes today in Europe/Berlin, not in UTC', () => {
      // 1 January 2027, 00:30 in Berlin, still 31 December in UTC.
      expect(exemptionUsageDateError('2027-01-01', 2027, new Date('2026-12-31T23:30:00Z'))).toBe(
        null,
      );
    });
  });

  describe('the 80 % notice', () => {
    it('rounds the used percent down', () => {
      expect([
        exemptionUsedPercent(0, 50_000),
        exemptionUsedPercent(39_999, 50_000),
        exemptionUsedPercent(40_000, 50_000),
        exemptionUsedPercent(49_999, 50_000),
        exemptionUsedPercent(50_000, 50_000),
      ]).toEqual([0, 79, 80, 99, 100]);
    });

    it.each<[string, [number, number], [number, number], boolean]>([
      ['from below to exactly 80 %', [39_999, 50_000], [40_000, 50_000], true],
      ['from 0 to 100 %', [0, 50_000], [50_000, 50_000], true],
      ['staying below', [0, 50_000], [39_999, 50_000], false],
      ['from 80 % on', [40_000, 50_000], [45_000, 50_000], false],
      ['dropping below', [45_000, 50_000], [10_000, 50_000], false],
      ['a lower order', [30_000, 50_000], [30_000, 37_500], true],
      ['a lower order, still below', [30_000, 50_000], [30_000, 37_501], false],
      ['a higher order', [40_000, 50_000], [40_000, 60_000], false],
    ])('%s: %s', (_, [usedBefore, amountBefore], [usedAfter, amountAfter], reached) => {
      expect(
        reachesExemptionNotice(
          { usedCents: usedBefore, amountCents: amountBefore },
          { usedCents: usedAfter, amountCents: amountAfter },
        ),
      ).toBe(reached);
    });

    it('counts in integers, also for amounts near the largest', () => {
      const amount = 99_999_999_999;
      const at = Math.ceil((amount * 80) / 100);
      expect(
        reachesExemptionNotice(
          { usedCents: at - 1, amountCents: amount },
          { usedCents: at, amountCents: amount },
        ),
      ).toBe(true);
    });
  });

  it('assesses one person single and two jointly', () => {
    expect([assessmentOf(['a']), assessmentOf(['a', 'b'])]).toEqual(['single', 'joint']);
  });
});
