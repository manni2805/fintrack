import type { HealthResponse } from '@fintrack/shared';
import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class HealthController {
  /** Liveness check for Docker and monitoring; it does not touch the database. */
  @Get()
  check(): HealthResponse {
    return { status: 'ok' };
  }
}
