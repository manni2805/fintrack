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

/** The largest file that can be uploaded as a logo (B27). */
export const BANK_LOGO_MAX_MEGABYTES = 2;
/** The largest width and height of an uploaded logo, in pixels. */
export const BANK_LOGO_MAX_SIDE = 4096;
/** What can be uploaded, e.g. for `accept` of a file field. The API looks at the content. */
export const BANK_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

/** A bank of the catalogue as a household sees it (`GET /api/households/:hid/banks`). */
export interface BankInfo {
  key: BankKey;
  name: string;
  /**
   * Set if the household has its own logo for the bank, else null: show the initials. It changes with
   * every upload, so `…/bank-logos/:bankKey?v=<logoVersion>` is a new address for a new logo.
   */
  logoVersion: string | null;
}

/** The bank with this key, or `undefined` for an unknown one. */
export function bankByKey(key: string): (typeof BANKS)[number] | undefined {
  return BANKS.find((bank) => bank.key === key);
}

/** True if `value` is a key of the catalogue. */
export function isBankKey(value: unknown): value is BankKey {
  return typeof value === 'string' && bankByKey(value) !== undefined;
}
