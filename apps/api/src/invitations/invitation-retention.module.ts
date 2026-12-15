import { Module } from '@nestjs/common';
import { InvitationRetention } from './invitation-retention.service.js';

/** Apart from `InvitationsModule`, which needs the `AuthModule` that runs the clean-up. */
@Module({ providers: [InvitationRetention], exports: [InvitationRetention] })
export class InvitationRetentionModule {}
