import { type BankKey, isBankKey } from '@fintrack/shared';
import type { PipeTransform } from '@nestjs/common';
import { householdNotFound } from '../households/access/household-access.js';

/** A bank key in a path: one that is not in the catalogue is like an unknown record (404). */
export class BankKeyPipe implements PipeTransform<string, BankKey> {
  transform(value: string): BankKey {
    if (!isBankKey(value)) throw householdNotFound();
    return value;
  }
}
