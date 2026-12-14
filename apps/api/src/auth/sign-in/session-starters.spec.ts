import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SOURCES = fileURLToPath(new URL('../../', import.meta.url));

/** The source files (no tests) that contain `text`, relative to `src/`, with forward slashes. */
const filesContaining = (text: string): string[] =>
  readdirSync(SOURCES, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
    .filter((file) => readFileSync(path.join(SOURCES, file), 'utf8').includes(text))
    .map((file) => file.replaceAll('\\', '/'))
    .sort();

describe('starting a session for a user (ADR 0024)', () => {
  it('happens only in the service that completes every sign-in', () => {
    expect(filesContaining('.startSignedIn(')).toEqual([
      'auth/sign-in/sign-in-completion.service.ts',
    ]);
  });

  it('writes session rows only in the session service', () => {
    expect(filesContaining('insert(UserSession')).toEqual(['auth/session/session.service.ts']);
    expect(filesContaining('INSERT INTO user_session')).toEqual([]);
  });
});
