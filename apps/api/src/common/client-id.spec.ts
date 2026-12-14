import { CLIENT_ID_OUT_OF_WINDOW, ErrorCode } from '@fintrack/shared';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ApiException } from '../http/api-exception.js';
import { assertClientId } from './client-id.js';
import { uuidv7 } from './uuid.js';

const NOW = new Date('2026-12-14T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const at = (offset: number) => uuidv7(new Date(NOW.getTime() + offset));

/** The field errors `assertClientId` throws, or `null` if it accepts the id. */
function errorsOf(id: string): unknown {
  try {
    assertClientId(id, NOW);
    return null;
  } catch (error) {
    if (!(error instanceof ApiException)) throw error;
    expect(error.getStatus()).toBe(400);
    expect(error.code).toBe(ErrorCode.VALIDATION_FAILED);
    return error.errors;
  }
}

describe('assertClientId (ADR 0017)', () => {
  it.each([
    ['now', 0],
    ['24 hours ago', -24 * HOUR],
    ['in 24 hours', 24 * HOUR],
  ])('accepts a UUID v7 from %s', (_, offset) => {
    expect(errorsOf(at(offset))).toBeNull();
  });

  it('accepts upper case', () => {
    expect(errorsOf(at(0).toUpperCase())).toBeNull();
  });

  it.each([
    ['more than 24 hours ago', -24 * HOUR - 1],
    ['more than 24 hours ahead', 24 * HOUR + 1],
  ])('refuses a UUID v7 from %s', (_, offset) => {
    expect(errorsOf(at(offset))).toEqual({ id: { code: CLIENT_ID_OUT_OF_WINDOW, params: {} } });
  });

  it.each([
    ['a UUID v4', randomUUID()],
    ['another variant', at(0).replace(/^(.{19})./, '$1c')],
    ['no UUID', 'account-1'],
    ['an empty string', ''],
    ['text around a UUID', ` ${at(0)}\n`],
  ])('refuses %s', (_, id) => {
    expect(errorsOf(id)).toEqual({ id: { code: 'IS_UUID', params: {} } });
  });
});
