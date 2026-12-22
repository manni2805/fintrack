import { Controller, Get, Req } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { clientAddress } from '../../http/client-address.js';
import { problemResponse } from '../../openapi/problem-response.js';
import { AdminOnly } from '../admin-only.decorator.js';
import { AdminStatusDto } from './admin-status.dto.js';
import { AdminStatusService } from './admin-status.service.js';

/** Whether FinTrack is set up correctly (S34, ADR 0030). */
@ApiTags('admin')
@AdminOnly()
@Controller('admin/status')
export class AdminStatusController {
  constructor(private readonly status: AdminStatusService) {}

  @Get()
  @ApiOperation({
    summary: 'Whether FinTrack is set up correctly',
    description:
      'Only to look at: the values come from environment variables and the database. Never a secret, nor whether one is set.',
  })
  @ApiOkResponse({ type: AdminStatusDto })
  @ApiResponse({ status: 401, ...problemResponse('UNAUTHENTICATED') })
  @ApiResponse({
    status: 403,
    ...problemResponse('FORBIDDEN: not the administrator of this instance.'),
  })
  get(@Req() request: Request): Promise<AdminStatusDto> {
    return this.status.get(clientAddress(request));
  }
}
