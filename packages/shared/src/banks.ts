/** A bank of the catalogue. FinTrack bundles no logos and no brand colours (trademarks). */
export interface Bank {
  key: string;
  /** A proper name, the same in every language. */
  name: string;
}

/**
 * The bank catalogue (B09, S17). The keys are stored in the database (`account.bank_key`): never
 * rename or remove one, only add new ones. A bank that is missing is entered as a name
 * (`account.bank_name`).
 */
export const BANKS = [
  { key: 'sparkasse', name: 'Sparkasse' },
  { key: 'volksbank', name: 'Volksbank Raiffeisenbank' },
  { key: 'deutsche-bank', name: 'Deutsche Bank' },
  { key: 'commerzbank', name: 'Commerzbank' },
  { key: 'dkb', name: 'DKB' },
  { key: 'comdirect', name: 'comdirect' },
  { key: 'n26', name: 'N26' },
  { key: 'trade-republic', name: 'Trade Republic' },
  { key: 'postbank', name: 'Postbank' },
  { key: 'santander', name: 'Santander' },
  { key: 'ing', name: 'ING' },
  { key: 'consorsbank', name: 'Consorsbank' },
  { key: 'targobank', name: 'Targobank' },
  { key: 'hypovereinsbank', name: 'HypoVereinsbank' },
  { key: '1822direkt', name: '1822direkt' },
  { key: 'scalable-capital', name: 'Scalable Capital' },
] as const satisfies readonly Bank[];

export type BankKey = (typeof BANKS)[number]['key'];

/** The bank with this key, or `undefined` for an unknown one. */
export function bankByKey(key: string): (typeof BANKS)[number] | undefined {
  return BANKS.find((bank) => bank.key === key);
}

/** True if `value` is a key of the catalogue. */
export function isBankKey(value: unknown): value is BankKey {
  return typeof value === 'string' && bankByKey(value) !== undefined;
}
