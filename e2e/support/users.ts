import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Api, SIGNED_OUT, type StorageState } from './api.ts';
import { password, stateFile } from './environment.ts';

export interface User {
  name: string;
  email: string;
  /** The session, for `storageState`. */
  state: StorageState;
}

export const ADMIN = 'admin';

export function saveUser(key: string, user: User): void {
  writeFileSync(stateFile(key), JSON.stringify(user));
}

const loadUser = (key: string) => JSON.parse(readFileSync(stateFile(key), 'utf8')) as User;

/**
 * The user `key`, created on first use through a household invitation of the instance admin. A
 * worker that starts again (after a failure, for the next project) finds the user of its place, so
 * a run needs few invitations and sign-ins and stays below the rate limits.
 */
export async function ensureUser(key: string, name: string): Promise<User> {
  if (existsSync(stateFile(key))) return loadUser(key);
  const admin = await Api.open(loadUser(ADMIN).state);
  const api = await Api.open(SIGNED_OUT);
  try {
    const { id } = await admin.household(`Start ${key}`);
    const email = `${key}-${randomUUID().slice(0, 8)}@example.test`;
    await api.register(await admin.invite(id, false), { name, email, password: password() });
    const user = { name, email, state: await api.state() };
    saveUser(key, user);
    return user;
  } finally {
    await admin.close();
    await api.close();
  }
}
