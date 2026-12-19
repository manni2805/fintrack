import { Module } from '@nestjs/common';
import { HouseholdAccessModule } from '../households/access/household-access.module.js';
import { HouseholdPersonsController } from './household-persons.controller.js';
import { PersonsController } from './persons.controller.js';
import { PersonsService } from './persons.service.js';

/**
 * The tax exemption (E2; ADR 0002, ADR 0027): persons, holders, exemption years and orders, kept in
 * the managing user's private household.
 */
@Module({
  imports: [HouseholdAccessModule],
  controllers: [HouseholdPersonsController, PersonsController],
  providers: [PersonsService],
})
export class ExemptionModule {}
