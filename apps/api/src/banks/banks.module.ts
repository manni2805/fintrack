import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ExclusiveSlot } from '../common/exclusive-slot.js';
import { HouseholdAccessModule } from '../households/access/household-access.module.js';
import { BanksController } from './banks.controller.js';
import { BanksService } from './banks.service.js';
import { LOGO_CONVERSION_SLOT, LOGO_WAIT_MS } from './logo-slot.js';

/** The bank catalogue of a household with its own logos. */
@Module({
  imports: [AuthModule, HouseholdAccessModule],
  controllers: [BanksController],
  providers: [
    BanksService,
    { provide: LOGO_CONVERSION_SLOT, useFactory: () => new ExclusiveSlot(LOGO_WAIT_MS) },
  ],
})
export class BanksModule {}
