import { describe, expect, it } from 'vitest';
import {
  type ExportFilter,
  calendarDate,
  createdAtLine,
  exportFileName,
  filterLine,
  money,
  signedMoney,
} from './export-format.js';

const NBSP = '\u00A0';
const NNBSP = '\u202F';

const noFilter: ExportFilter = {
  years: [],
  months: [],
  accounts: [],
  goals: [],
  rateCount: 0,
  cycleNo: null,
  type: null,
};

describe('money', () => {
  it.each([
    ['de', 123450, `1.234,50${NBSP}€`],
    ['en', 123450, '€1,234.50'],
    ['de', 0, `0,00${NBSP}€`],
    ['en', 99_999_999_999, '€999,999,999.99'],
    ['de', -4500, `−45,00${NBSP}€`],
    ['en', -4500, '−€45.00'],
  ] as const)('formats %s %i like the app', (language, cents, text) => {
    expect(money(cents, language)).toBe(text);
  });

  it('refuses anything but whole cents', () => {
    expect(() => money(1.5, 'de')).toThrow(RangeError);
  });
});

describe('signedMoney', () => {
  it.each([
    ['de', 'in', `+${NNBSP}45,00${NBSP}€`],
    ['de', 'out', `−${NNBSP}45,00${NBSP}€`],
    ['en', 'in', `+${NNBSP}€45.00`],
    ['en', 'out', `−${NNBSP}€45.00`],
  ] as const)('puts the sign of %s %s before the amount', (language, type, text) => {
    expect(signedMoney(4500, type, language)).toBe(text);
  });
});

describe('calendarDate', () => {
  it.each([
    ['de', '2026-05-04', '04.05.2026'],
    ['en', '2026-05-04', '04/05/2026'],
    ['de', '2000-01-01', '01.01.2000'],
    ['en', '2199-12-31', '31/12/2199'],
  ] as const)('writes %s %s as %s, without a time zone', (language, date, text) => {
    expect(calendarDate(date, language)).toBe(text);
  });
});

describe('createdAtLine', () => {
  it.each([
    ['de', 'Europe/Berlin', '2026-12-18T13:05:00Z', 'Erstellt am 18. Dezember 2026, 14:05 Uhr'],
    ['en', 'Europe/Berlin', '2026-12-18T13:05:00Z', 'Created on 18 December 2026, 14:05'],
    // Summer time, and the day after in Berlin.
    ['de', 'Europe/Berlin', '2026-07-31T22:30:00Z', 'Erstellt am 1. August 2026, 00:30 Uhr'],
    ['en', 'Asia/Kathmandu', '2026-12-18T18:20:00Z', 'Created on 19 December 2026, 00:05'],
    // A name this server does not know: the time in Berlin.
    ['en', 'Mars/Olympus_Mons', '2026-12-18T13:05:00Z', 'Created on 18 December 2026, 14:05'],
  ] as const)('tells the moment in %s in %s', (language, timeZone, at, text) => {
    expect(createdAtLine(new Date(at), language, timeZone)).toBe(text);
  });
});

describe('filterLine', () => {
  it.each([
    ['de', 'Alle Transaktionen'],
    ['en', 'All transactions'],
  ] as const)('says “all” in %s without a filter', (language, text) => {
    expect(filterLine(noFilter, language)).toBe(text);
  });

  it('names every filter in words', () => {
    const filter: ExportFilter = {
      years: [2026, 2025],
      months: [6, 5],
      accounts: ['Tagesgeld'],
      goals: ['Auto', 'Urlaub'],
      rateCount: 2,
      cycleNo: 3,
      type: 'out',
    };
    expect(filterLine(filter, 'de')).toBe(
      'Jahr: 2025, 2026 · Monat: Mai, Juni · Konto: Tagesgeld · Sparziel: Auto, Urlaub · Durchlauf: 3 · Sparrate: 2 ausgewählt · Typ: Auszahlungen',
    );
    expect(filterLine(filter, 'en')).toBe(
      'Year: 2025, 2026 · Month: May, June · Account: Tagesgeld · Savings goal: Auto, Urlaub · Cycle: 3 · Savings rate: 2 selected · Type: Withdrawals',
    );
  });

  it('leaves out the filters that are not set', () => {
    expect(filterLine({ ...noFilter, years: [2026], type: 'in' }, 'en')).toBe(
      'Year: 2026 · Type: Deposits',
    );
  });
});

describe('exportFileName', () => {
  it.each<[readonly number[], readonly number[], 'csv' | 'pdf', string]>([
    [[], [], 'csv', 'fintrack-transactions-all.csv'],
    [[2026], [], 'pdf', 'fintrack-transactions-2026.pdf'],
    [[2026], [5], 'csv', 'fintrack-transactions-2026-05.csv'],
    [[2026, 2026], [12, 12], 'pdf', 'fintrack-transactions-2026-12.pdf'],
    [[2025, 2026], [5], 'csv', 'fintrack-transactions-all-05.csv'],
    [[2026], [5, 6], 'pdf', 'fintrack-transactions-2026.pdf'],
  ])('names years %j and months %j as %s: %s', (years, months, format, name) => {
    expect(exportFileName({ years, months }, format)).toBe(name);
  });
});
