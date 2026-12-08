import type { HealthResponse } from '@fintrack/shared';
import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { problemResponse } from '../openapi/problem-response.js';

@ApiTags('health')
@Controller('health')
export class HealthController {
  /**
   * Liveness check for Docker and monitoring (ADR 0015): public, minimal answer, no version or
   * dependency details. It does not touch the database.
   */
  @Get()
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
  @ApiResponse({
    status: 429,
    ...problemResponse('RATE_LIMITED: too many requests from this client.'),
  })
  getHealth(): HealthResponse {
    return { status: 'ok' };
  }
}
