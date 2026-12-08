import type { ValidationError } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { fieldErrorCode, toFieldErrors } from './validation.js';

describe('fieldErrorCode', () => {
  it.each([
    ['isString', 'IS_STRING'],
    ['maxLength', 'MAX_LENGTH'],
    ['isUUID', 'IS_UUID'],
    ['whitelistValidation', 'UNKNOWN_FIELD'],
  ])('maps %s to %s', (constraint, code) => {
    expect(fieldErrorCode(constraint)).toBe(code);
  });
});

describe('toFieldErrors', () => {
  const error = (property: string, constraints?: string[], children: ValidationError[] = []) =>
    ({
      property,
      constraints: constraints && Object.fromEntries(constraints.map((c) => [c, `message ${c}`])),
      children,
    }) as ValidationError;

  it('reports one code per field, keyed by the dotted path, sorted', () => {
    expect(
      toFieldErrors([
        error('name', ['maxLength', 'isString']),
        error('items', undefined, [error('0', undefined, [error('amountCents', ['isInt'])])]),
      ]),
    ).toEqual({
      'items.0.amountCents': { code: 'IS_INT', params: {} },
      name: { code: 'IS_STRING', params: {} },
    });
  });

  it('never passes on the messages of class-validator', () => {
    expect(JSON.stringify(toFieldErrors([error('name', ['isString'])]))).not.toContain('message');
  });
});
