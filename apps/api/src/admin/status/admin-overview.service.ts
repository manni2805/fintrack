import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { InstanceSettingsService } from '../../instance/instance-settings.service.js';
import { AppInvitationService } from '../../invitations/app-invitation.service.js';
import { MailService } from '../../mail/mail.service.js';
import type { AdminOverviewDto, AdminUserCountsDto } from './admin-overview.dto.js';
import { GatewayCheck } from './container-gateways.js';

/** The numbers of the start page of the administration (S30, ADR 0030). */
@Injectable()
export class AdminOverviewService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: InstanceSettingsService,
    private readonly invitations: AppInvitationService,
    private readonly mail: MailService,
    private readonly gateways: GatewayCheck,
  ) {}

  async get(clientAddress: string): Promise<AdminOverviewDto> {
    const [users, settings, openInvitations, isGateway] = await Promise.all([
      this.users(),
      this.settings.get(),
      this.invitations.countOpen(),
      this.gateways.isGateway(clientAddress),
    ]);
    return {
      users,
      registrationMode: settings.registrationMode,
      openInvitations,
      notes: { clientAddress: isGateway, mailDisabled: !this.mail.enabled },
    };
  }

  private async users(): Promise<AdminUserCountsDto> {
    const [counts] = (await this.dataSource.query(
      'SELECT count(*)::int AS total, count(deactivated_at)::int AS deactivated FROM app_user',
    )) as [AdminUserCountsDto];
    return counts;
  }
}
