import { Module } from '@nestjs/common';
import { HouseholdAccessModule } from '../households/access/household-access.module.js';
import { AccountsController } from './accounts.controller.js';
import { AccountsService } from './accounts.service.js';
import { HouseholdAccountsController } from './household-accounts.controller.js';

/** The accounts of a household, kept by hand. The account of a user is in `AccountModule`. */
@Module({
  imports: [HouseholdAccessModule],
  controllers: [HouseholdAccountsController, AccountsController],
  providers: [AccountsService],
})
export class AccountsModule {}
