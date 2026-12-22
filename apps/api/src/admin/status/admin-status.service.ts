import { isIPv6 } from 'node:net';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MfaPolicyService } from '../../auth/mfa/mfa-policy.service.js';
import { APP_CONFIG, type AppConfig, mailboxAddress } from '../../config/app-config.js';
import { RATES_RUN_JOB } from '../../rates/rates-run.js';
import type { AdminMailServerDto, AdminStatusDto } from './admin-status.dto.js';
import { GatewayCheck } from './container-gateways.js';

/** Whether FinTrack is set up correctly (S34, ADR 0030). */
@Injectable()
export class AdminStatusService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly dataSource: DataSource,
    private readonly mfaPolicy: MfaPolicyService,
    private readonly gateways: GatewayCheck,
  ) {}

  /**
   * Every value is named here, one by one: a part of the configuration that is copied as a whole
   * would take a secret along sooner or later.
   */
  async get(clientAddress: string): Promise<AdminStatusDto> {
    const [clientAddressIsGateway, database] = await Promise.all([
      this.gateways.isGateway(clientAddress),
      this.database(),
    ]);
    return {
      localMfa: this.mfaPolicy.local,
      mail: this.mail(),
      appUrl: this.config.appOrigin,
      clientAddress,
      clientAddressIsGateway,
      databaseSizeBytes: database.sizeBytes,
      lastRatesRunAt: database.lastRatesRunAt,
    };
  }

  private mail(): AdminMailServerDto | null {
    const { smtp } = this.config;
    if (smtp === null) return null;
    const host = isIPv6(smtp.host) ? `[${smtp.host}]` : smtp.host;
    return { server: `${host}:${smtp.port}`, sender: mailboxAddress(smtp.from) };
  }

  private async database(): Promise<{ sizeBytes: number; lastRatesRunAt: string | null }> {
    const [row] = (await this.dataSource.query(
      `SELECT pg_database_size(current_database()) AS size,
              (SELECT succeeded_at FROM job_run WHERE job = $1) AS ran_at`,
      [RATES_RUN_JOB],
    )) as [{ size: string; ran_at: Date | null }];
    return { sizeBytes: Number(row.size), lastRatesRunAt: row.ran_at?.toISOString() ?? null };
  }
}
