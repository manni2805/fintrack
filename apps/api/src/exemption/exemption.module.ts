import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { HouseholdAccessModule } from '../households/access/household-access.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ExemptionAllowancesController } from './exemption-allowances.controller.js';
import { ExemptionOrdersController } from './exemption-orders.controller.js';
import { ExemptionOrdersService } from './exemption-orders.service.js';
import { ExemptionReading } from './exemption-reading.service.js';
import { ExemptionSharesController } from './exemption-shares.controller.js';
import { ExemptionSharesService } from './exemption-shares.service.js';
import { ExemptionUsagesController } from './exemption-usages.controller.js';
import { ExemptionUsagesService } from './exemption-usages.service.js';
import { ExemptionYearsController } from './exemption-years.controller.js';
import { ExemptionYearsService } from './exemption-years.service.js';
import { HouseholdExemptionController } from './household-exemption.controller.js';
import { HouseholdPersonsController } from './household-persons.controller.js';
import { PersonsController } from './persons.controller.js';
import { PersonsService } from './persons.service.js';

/**
 * The tax exemption (E2; ADR 0002, ADR 0027): persons, holders, exemption years, orders
 * and their usages, kept in the managing user's private household, and the shares that show a holder
 * in a shared household (ADR 0011, exception).
 */
@Module({
  imports: [AuditModule, HouseholdAccessModule, NotificationsModule],
  controllers: [
    HouseholdPersonsController,
    PersonsController,
    HouseholdExemptionController,
    ExemptionYearsController,
    ExemptionAllowancesController,
    ExemptionOrdersController,
    ExemptionUsagesController,
    ExemptionSharesController,
  ],
  providers: [
    ExemptionReading,
    PersonsService,
    ExemptionYearsService,
    ExemptionOrdersService,
    ExemptionUsagesService,
    ExemptionSharesService,
  ],
})
export class ExemptionModule {}
