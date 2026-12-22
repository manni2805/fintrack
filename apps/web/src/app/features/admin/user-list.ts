import type { AdminUserSummary } from '@fintrack/shared';

type Named = Pick<AdminUserSummary, 'name' | 'email'>;

/** By name as the reader's language sorts, then by address. */
export function byName(locale: string): (a: Named, b: Named) => number {
  const { compare } = new Intl.Collator(locale);
  return (a, b) => compare(a.name, b.name) || compare(a.email, b.email);
}

/** Active accounts first, then the deactivated ones, each by name as the reader's language sorts. */
export function sortUsers(users: readonly AdminUserSummary[], locale: string): AdminUserSummary[] {
  const compare = byName(locale);
  return [...users].sort((a, b) => Number(a.deactivated) - Number(b.deactivated) || compare(a, b));
}

/** Only an active person with a second factor can get the role (B38, ADR 0030). */
export const canBecomeAdministrator = ({ deactivated, mfaEnabled }: AdminUserSummary): boolean =>
  !deactivated && mfaEnabled;

/** Everybody but the administrator (B38): those who can get the role first, each by name. */
export function sortForTransfer(
  users: readonly AdminUserSummary[],
  locale: string,
): AdminUserSummary[] {
  const compare = byName(locale);
  return users
    .filter(({ isInstanceAdmin }) => !isInstanceAdmin)
    .sort(
      (a, b) =>
        Number(canBecomeAdministrator(b)) - Number(canBecomeAdministrator(a)) || compare(a, b),
    );
}

/** Those whose name or address contains the text, without regard to case; everybody without a text. */
export function findUsers(
  users: readonly AdminUserSummary[],
  text: string,
  locale: string,
): AdminUserSummary[] {
  // An umlaut can be one character or a letter with a mark, depending on the keyboard.
  const plain = (value: string) => value.normalize('NFC').toLocaleLowerCase(locale);
  const wanted = plain(text.trim());
  return users.filter(({ name, email }) => [name, email].some((v) => plain(v).includes(wanted)));
}
