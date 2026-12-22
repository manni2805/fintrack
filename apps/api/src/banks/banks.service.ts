import { randomUUID } from 'node:crypto';
import { BANKS, type BankKey, bankByKey } from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CLOCK, type Clock } from '../common/clock.js';
import type { ExclusiveSlot } from '../common/exclusive-slot.js';
import {
  HouseholdAccess,
  type HouseholdContext,
  householdNotFound,
} from '../households/access/household-access.js';
import { BankLogo } from './bank-logo.entity.js';
import type { BankDto } from './dto/bank.dto.js';
import { logoImage } from './logo-image.js';
import { LOGO_CONVERSION_SLOT, inLogoSlot } from './logo-slot.js';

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
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: HouseholdAccess,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(LOGO_CONVERSION_SLOT) private readonly slot: ExclusiveSlot,
  ) {}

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

  /** Converts an uploaded image and stores the result in place of the logo there was. */
  async replaceLogo(
    { householdId, userId }: HouseholdContext,
    bankKey: BankKey,
    original: Buffer,
  ): Promise<BankDto> {
    // Before the transaction, so no connection or lock waits for the conversion.
    const image = await inLogoSlot(this.slot, () => logoImage(original));
    const version = randomUUID();
    await this.dataSource.transaction(async (manager) => {
      await this.access.require(userId, householdId, 'bankLogos.manage', manager, { lock: true });
      await manager.upsert(
        BankLogo,
        {
          householdId,
          bankKey,
          image,
          version,
          uploadedBy: userId,
          uploadedAt: this.clock.now(),
        },
        ['householdId', 'bankKey'],
      );
    });
    return bankDto(bankKey, version);
  }

  /** Removes the logo; the bank has its initials again. Nothing happens if there is none. */
  async removeLogo({ householdId, userId }: HouseholdContext, bankKey: BankKey): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.access.require(userId, householdId, 'bankLogos.manage', manager, { lock: true });
      await manager.delete(BankLogo, { householdId, bankKey });
    });
  }
}
