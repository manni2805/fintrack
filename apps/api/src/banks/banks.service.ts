import { BANKS, type BankKey, bankByKey } from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { type HouseholdContext, householdNotFound } from '../households/access/household-access.js';
import { BankLogo } from './bank-logo.entity.js';
import type { BankDto } from './dto/bank.dto.js';

const bankDto = (key: BankKey, logoVersion: string | null): BankDto => ({
  key,
  name: bankByKey(key)?.name ?? key,
  logoVersion,
});

/**
 * The bank catalogue as a household sees it, with its own logos (S17, B27, ADR 0029). Every member
 * sees them, whatever the household shares; only admins change them. Changes are not in the audit
 * log, which is for security events.
 */
@Injectable()
export class BanksService {
  constructor(private readonly dataSource: DataSource) {}

  /** The whole catalogue in its order; never reads an image. */
  async list({ householdId }: HouseholdContext): Promise<BankDto[]> {
    const logos = await this.dataSource.manager.find(BankLogo, {
      select: { bankKey: true, version: true },
      where: { householdId },
    });
    const versions = new Map(logos.map(({ bankKey, version }) => [bankKey, version]));
    return BANKS.map(({ key }) => bankDto(key, versions.get(key) ?? null));
  }

  /** The household's own logo of a bank; 404 without one. */
  async logo(
    { householdId }: HouseholdContext,
    bankKey: BankKey,
  ): Promise<Pick<BankLogo, 'image' | 'version'>> {
    const logo = await this.dataSource.manager.findOne(BankLogo, {
      select: { householdId: true, bankKey: true, image: true, version: true },
      where: { householdId, bankKey },
    });
    if (logo === null) throw householdNotFound();
    return logo;
  }
}
