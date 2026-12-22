// Bank fixtures for specs, as the API returns them. Used by specs only; no real logos (CLAUDE.md).
import { BANKS, type BankInfo, type BankKey } from '@fintrack/shared';
import { PRIVATE_ID } from './households';
import { textOf } from './test-app';

export const banksUrl = (householdId = PRIVATE_ID) => `/api/households/${householdId}/banks`;
export const logoUrl = (key: BankKey, householdId = PRIVATE_ID) =>
  `/api/households/${householdId}/bank-logos/${key}`;

/** The catalogue; the banks in `logos` have an own logo of that version. */
export const bankList = (logos: Partial<Record<BankKey, string>> = {}): BankInfo[] =>
  BANKS.map(({ key, name }) => ({ key, name, logoVersion: logos[key] ?? null }));

export const bankInfo = (key: BankKey, logoVersion: string | null = null): BankInfo => {
  const bank = bankList(logoVersion ? { [key]: logoVersion } : {}).find((one) => one.key === key);
  if (!bank) throw new Error(`no bank ${key}`);
  return bank;
};

/** A file as the picker hands it over; its content is no picture, as nothing here reads it. */
export const imageFile = (size = 100, type = 'image/png'): File =>
  new File([new Uint8Array(size)], 'logo.png', { type });

/** What the tile of each row shows, by the title of the row: the address of a picture, or the initials. */
export const tilesIn = (root: ParentNode): Record<string, string> =>
  Object.fromEntries(
    [...root.querySelectorAll('pn-list-row')].map((row) => {
      const tile = row.querySelector('.pn-row-icon > pn-avatar');
      const shows = tile?.querySelector('img')?.getAttribute('src') ?? textOf(tile);
      return [textOf(row.querySelector('.pn-row-title')), shows];
    }),
  );
