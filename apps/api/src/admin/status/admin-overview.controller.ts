import { Controller, Get, Req } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { clientAddress } from '../../http/client-address.js';
import { problemResponse } from '../../openapi/problem-response.js';
import { AdminOnly } from '../admin-only.decorator.js';
import { AdminOverviewDto } from './admin-overview.dto.js';
import { AdminOverviewService } from './admin-overview.service.js';

/** The start page of the administration (S30, ADR 0030). */
@ApiTags('admin')
@AdminOnly()
@Controller('admin/overview')
export class AdminOverviewController {
  constructor(private readonly overview: AdminOverviewService) {}

  @Get()
  @ApiOperation({ summary: 'The numbers of the administration, in one request' })
  @ApiOkResponse({ type: AdminOverviewDto })
  @ApiResponse({ status: 401, ...problemResponse('UNAUTHENTICATED') })
  @ApiResponse({
    status: 403,
    ...problemResponse('FORBIDDEN: not the administrator of this instance.'),
  })
  get(@Req() request: Request): Promise<AdminOverviewDto> {
    return this.overview.get(clientAddress(request));
  }
}
