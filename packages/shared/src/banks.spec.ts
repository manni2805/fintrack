import { describe, expect, it } from 'vitest';
import { BANKS, bankByKey, isBankKey } from './index.js';

describe('bank catalogue', () => {
  it('has the banks of the first version; keys are stored, so none is renamed or removed', () => {
    expect(Object.fromEntries(BANKS.map(({ key, name }) => [key, name]))).toMatchObject({
      sparkasse: 'Sparkasse',
      volksbank: 'Volksbank Raiffeisenbank',
      'deutsche-bank': 'Deutsche Bank',
      commerzbank: 'Commerzbank',
      dkb: 'DKB',
      comdirect: 'comdirect',
      n26: 'N26',
      'trade-republic': 'Trade Republic',
      postbank: 'Postbank',
      santander: 'Santander',
      ing: 'ING',
      consorsbank: 'Consorsbank',
      targobank: 'Targobank',
      hypovereinsbank: 'HypoVereinsbank',
      '1822direkt': '1822direkt',
      'scalable-capital': 'Scalable Capital',
    });
  });

  it('has unique keys in kebab case and holds only key and name', () => {
    expect(new Set(BANKS.map((bank) => bank.key)).size).toBe(BANKS.length);
    for (const bank of BANKS) {
      expect(bank.key).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(Object.keys(bank)).toEqual(['key', 'name']);
    }
  });

  it('finds a bank by its key', () => {
    expect(bankByKey('ing')).toEqual({ key: 'ing', name: 'ING' });
    expect(bankByKey('ING')).toBeUndefined();
    expect(bankByKey('constructor')).toBeUndefined();
  });

  it.each(['ING', 'unknown', '', 'toString', null, undefined, 1])('rejects the key %s', (key) => {
    expect(isBankKey(key)).toBe(false);
  });

  it('accepts every key of the catalogue', () => {
    for (const { key } of BANKS) expect(isBankKey(key)).toBe(true);
  });
});
