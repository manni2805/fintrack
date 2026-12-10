import type { HealthResponse } from '@fintrack/shared';
import { Controller, Get, Header } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../auth/session/public.decorator.js';

@ApiTags('health')
// Monitoring and the Docker healthcheck must never lock themselves out (ADR 0015).
@SkipThrottle()
// No session needed and none looked up: the check never touches the database.
@Public()
@Controller('health')
export class HealthController {
  /**
   * Liveness check for Docker and monitoring (ADR 0015): public, minimal answer, no version or
   * dependency details. It never touches the database, is not rate limited and is never cached.
   */
  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Liveness check',
    description: 'Public. Answers only `{ "status": "ok" }`.',
  })
  @ApiOkResponse({
    description: 'The API process is up.',
    schema: {
      type: 'object',
      required: ['status'],
      additionalProperties: false,
      properties: { status: { type: 'string', enum: ['ok'] } },
    },
  })
  getHealth(): HealthResponse {
    return { status: 'ok' };
  }
}
