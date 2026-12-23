import { DOCUMENT, Injectable, InjectionToken, inject } from '@angular/core';

/**
 * `localStorage` key that says who turned Web Push on in this browser (ADR 0031): `salt.hash`, a
 * random salt and the SHA-256 of the salt and the user id. Only the app of this very user recognises
 * it, and nobody can read a person from it.
 */
export const PUSH_MARK_KEY = 'fintrack-push';

/** The device storage for it, or `undefined` where the browser blocks it. */
export const PUSH_STORAGE = new InjectionToken<Storage | undefined>('PUSH_STORAGE', {
  providedIn: 'root',
  factory: () => {
    try {
      return inject(DOCUMENT).defaultView?.localStorage;
    } catch {
      return undefined;
    }
  },
});

const SALT_BYTES = 16;

const hex = (bytes: Uint8Array) =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

async function markOf(userId: string, salt: string): Promise<string> {
  const text = new TextEncoder().encode(`${salt}.${userId}`);
  return `${salt}.${hex(new Uint8Array(await crypto.subtle.digest('SHA-256', text)))}`;
}

/** Who turned Web Push on in this browser. A browser has one subscription for everybody. */
@Injectable({ providedIn: 'root' })
export class PushMark {
  private readonly storage = inject(PUSH_STORAGE);

  /** The mark of this user; `write()` stores it. */
  make(userId: string): Promise<string> {
    return markOf(userId, hex(crypto.getRandomValues(new Uint8Array(SALT_BYTES))));
  }

  async owner(userId: string): Promise<'me' | 'other' | 'nobody'> {
    const stored = this.read();
    if (!stored) return 'nobody';
    return stored === (await markOf(userId, stored.split('.')[0] ?? '')) ? 'me' : 'other';
  }

  read(): string | null {
    try {
      return this.storage?.getItem(PUSH_MARK_KEY) ?? null;
    } catch {
      return null;
    }
  }

  /** Whether the device keeps it. */
  write(mark: string): boolean {
    try {
      this.storage?.setItem(PUSH_MARK_KEY, mark);
      return this.storage !== undefined;
    } catch {
      return false;
    }
  }

  clear(): void {
    try {
      this.storage?.removeItem(PUSH_MARK_KEY);
    } catch {
      // Nothing could be stored either.
    }
  }
}
