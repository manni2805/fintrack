import { describe, expect, it } from 'vitest';
import {
  BOOKING_SOURCES,
  BOOKING_TYPES,
  EXPORT_FORMATS,
  EXPORT_MAX_BOOKINGS,
  EXPORT_TEXTS,
  LANGUAGES,
  exportText,
} from './index.js';

/** Every path of string leaves, e.g. `columns.date`, with the placeholders of its text. */
function leaves(value: unknown, path = ''): Record<string, string[]> {
  if (typeof value === 'string') {
    return { [path]: [...value.matchAll(/\{(\w+)\}/g)].map(([, name]) => name ?? '').sort() };
  }
  return Object.assign(
    {},
    ...Object.entries(value as object).map(([key, child]) =>
      leaves(child, path === '' ? key : `${path}.${key}`),
    ),
  ) as Record<string, string[]>;
}

describe('export of bookings', () => {
  it('offers CSV and PDF', () => {
    expect(EXPORT_FORMATS).toEqual(['csv', 'pdf']);
  });

  it('holds at most 10,000 bookings', () => {
    expect(EXPORT_MAX_BOOKINGS).toBe(10_000);
  });

  it('has the same texts and placeholders in German and English', () => {
    expect(leaves(EXPORT_TEXTS.de)).toEqual(leaves(EXPORT_TEXTS.en));
  });

  it.each(LANGUAGES)('names every type and source in %s', (language) => {
    const texts = EXPORT_TEXTS[language];
    for (const type of BOOKING_TYPES) {
      expect(texts.types[type]).not.toBe('');
      expect(texts.filter.types[type]).not.toBe('');
    }
    for (const source of BOOKING_SOURCES) expect(texts.sources[source]).not.toBe('');
  });

  it('uses the wording of the app', () => {
    expect(EXPORT_TEXTS.de.deletedUser).toBe('Gelöschte Person');
    expect(EXPORT_TEXTS.en.deletedUser).toBe('Deleted user');
    expect(EXPORT_TEXTS.de.privateHousehold).toBe('Privat');
    expect(EXPORT_TEXTS.en.privateHousehold).toBe('Private');
    expect(EXPORT_TEXTS.de.types).toEqual({ in: 'Einzahlung', out: 'Auszahlung' });
    expect(EXPORT_TEXTS.en.types).toEqual({ in: 'Deposit', out: 'Withdrawal' });
  });
});

describe('exportText', () => {
  it('fills the placeholders', () => {
    expect(exportText(EXPORT_TEXTS.en.page, { n: 2, count: 3 })).toBe('Page 2 of 3');
    expect(exportText(EXPORT_TEXTS.de.page, { n: 2, count: 3 })).toBe('Seite 2 von 3');
  });

  it('never fills a value a second time', () => {
    expect(exportText('{a} and {b}', { a: '{b}', b: 'x' })).toBe('{b} and x');
  });

  it('leaves an unknown placeholder as it is', () => {
    expect(exportText('{a} {missing}', { a: 1 })).toBe('1 {missing}');
  });

  it.each([
    ['en', 1, '1 transaction'],
    ['en', 2, '2 transactions'],
    ['de', 1, '1 Transaktion'],
    ['de', 0, '0 Transaktionen'],
  ] as const)('counts the bookings in %s: %i', (language, n, text) => {
    const { count } = EXPORT_TEXTS[language];
    expect(exportText(n === 1 ? count.one : count.other, { n })).toBe(text);
  });
});
