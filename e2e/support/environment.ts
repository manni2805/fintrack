import { readFileSync } from 'node:fs';
import path from 'node:path';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set: start the tests with pnpm test:e2e`);
  return value;
}

/** What tools/e2e.mjs hands over. */
export const environment = () => ({
  baseUrl: required('E2E_BASE_URL'),
  spki: required('E2E_SPKI'),
});

/** The password of every test user, random per run. Never put it into a name or a message. */
export const password = () => readFileSync(path.join(required('E2E_DIR'), 'user_password'), 'utf8');

/** A file in the temporary folder of the run, for sessions shared between workers. */
export const stateFile = (name: string) => path.join(required('E2E_DIR'), 'state', `${name}.json`);
