import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { normalizePassword } from '@fintrack/shared';

/**
 * Check against a bundled list of common passwords (ADR 0012): no external call, the list ships
 * with the API image. Entries and passwords are compared in their NFC form and lower case, so
 * `Password123456` matches the entry `password123456`.
 */
export interface CommonPasswordCheck {
  /** Number of entries, for the start-up log. */
  readonly size: number;
  isCommon(password: string): boolean;
}

/** Injection token of the `CommonPasswordCheck`. */
export const COMMON_PASSWORDS = Symbol('COMMON_PASSWORDS');

/**
 * The bundled list: `apps/api/data/common-passwords.txt`, copied next to `dist/` in the image.
 * The path is the same relative to `src/auth/password/` and `dist/auth/password/`.
 * It holds about 1,600 entries from SecLists (MIT, `LICENSE-SecLists.txt` next to it), filtered to
 * 12–128 code points; the file header names the source files, the commit and the filter.
 */
export const BUNDLED_COMMON_PASSWORDS_FILE = fileURLToPath(
  new URL('../../../data/common-passwords.txt', import.meta.url),
);

const comparable = (value: string): string => normalizePassword(value).toLowerCase();

export class CommonPasswordList implements CommonPasswordCheck {
  private constructor(private readonly entries: ReadonlySet<string>) {}

  /** One password per line; blank lines and lines starting with `#` are ignored. */
  static fromText(text: string): CommonPasswordList {
    const entries = new Set<string>();
    for (const line of text.split(/\r?\n/)) {
      const entry = line.trim();
      if (entry !== '' && !entry.startsWith('#')) entries.add(comparable(entry));
    }
    return new CommonPasswordList(entries);
  }

  get size(): number {
    return this.entries.size;
  }

  isCommon(password: string): boolean {
    return this.entries.has(comparable(password));
  }
}

export function loadCommonPasswords(file: string): CommonPasswordList {
  return CommonPasswordList.fromText(readFileSync(file, 'utf8'));
}
