import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { NewEmail } from './dto-fields.js';

class EmailDto {
  @NewEmail()
  email: unknown;
}

const failedConstraints = (email: unknown) => {
  const errors = validateSync(Object.assign(new EmailDto(), { email }));
  return errors.flatMap((error) => Object.keys(error.constraints ?? {}));
};

describe('NewEmail (ADR 0017)', () => {
  it.each([
    'erika@example.org',
    'erika.muster+fintrack@example.org',
    'jos\u00E9@example.org',
    'erika@m\u00FCller.example',
    '"erika..muster"@example.org',
  ])('accepts %j', (email) => {
    expect(failedConstraints(email)).toEqual([]);
  });

  it.each([
    ['an em space beside a dot', 'victim\u2003.\u2003attacker@example.org'],
    ['an em space without a dot', 'vic\u2003tim@example.org'],
    ['an ideographic space', 'victim\u3000.attacker@example.org'],
    ['a byte order mark', 'vic\uFEFFtim@example.org'],
    ['a space in the domain', 'erika@exam\u2003ple.org'],
    ['a quoted space', '"a b"@example.org'],
    ['a quoted tab', '"a\tb"@example.org'],
    ['a quoted delete character', '"a\u007Fb"@example.org'],
    ['a zero width space in the domain', 'erika@exam\u200Bple.org'],
    ['a soft hyphen in the domain', 'erika@exam\u00ADple.org'],
    ['a variation selector in the domain', 'erika@exam\uFE0Fple.org'],
    ['a zero width space in the local part', 'eri\u200Bka@example.org'],
  ])('refuses %s', (_name, email) => {
    expect(failedConstraints(email)).toEqual(['isEmail']);
  });

  it('refuses more than 254 characters and anything but a string', () => {
    const long = `erika@${'a'.repeat(60)}.${'b'.repeat(60)}.${'c'.repeat(60)}.${'d'.repeat(57)}.example`;
    expect(long).toHaveLength(254);
    expect(failedConstraints(long)).toEqual([]);
    expect(failedConstraints(`erika${long}`)).toContain('maxLength');
    expect(failedConstraints(42)).toContain('isString');
  });
});
