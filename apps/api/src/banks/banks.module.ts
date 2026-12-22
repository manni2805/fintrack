import { Module } from '@nestjs/common';
import { HouseholdAccessModule } from '../households/access/household-access.module.js';
import { BanksController } from './banks.controller.js';
import { BanksService } from './banks.service.js';

/** The bank catalogue of a household with its own logos. */
@Module({
  imports: [HouseholdAccessModule],
  controllers: [BanksController],
  providers: [BanksService],
})
export class BanksModule {}
