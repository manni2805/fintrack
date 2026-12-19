import { Module } from '@nestjs/common';
import { HouseholdAccessModule } from '../households/access/household-access.module.js';
import { ExemptionAllowancesController } from './exemption-allowances.controller.js';
import { ExemptionOrdersController } from './exemption-orders.controller.js';
import { ExemptionOrdersService } from './exemption-orders.service.js';
import { ExemptionYearsController } from './exemption-years.controller.js';
import { ExemptionYearsService } from './exemption-years.service.js';
import { HouseholdExemptionController } from './household-exemption.controller.js';
import { HouseholdPersonsController } from './household-persons.controller.js';
import { PersonsController } from './persons.controller.js';
import { PersonsService } from './persons.service.js';

/**
 * The tax exemption (E2; ADR 0002, ADR 0027): persons, holders, exemption years and orders, kept in
 * the managing user's private household.
 */
@Module({
  imports: [HouseholdAccessModule],
  controllers: [
    HouseholdPersonsController,
    PersonsController,
    HouseholdExemptionController,
    ExemptionYearsController,
    ExemptionAllowancesController,
    ExemptionOrdersController,
  ],
  providers: [PersonsService, ExemptionYearsService, ExemptionOrdersService],
})
export class ExemptionModule {}
