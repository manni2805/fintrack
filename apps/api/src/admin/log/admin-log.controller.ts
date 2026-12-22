import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { problemResponse } from '../../openapi/problem-response.js';
import { AdminOnly } from '../admin-only.decorator.js';
import { AdminLogPageDto, AdminLogQueryDto } from './admin-log.dto.js';
import { AdminLogService } from './admin-log.service.js';

/** The log of sign-ins, accounts and the administration (S35, B37, ADR 0030). */
@ApiTags('admin')
@AdminOnly()
@Controller('admin/audit-events')
export class AdminLogController {
  constructor(private readonly log: AdminLogService) {}

  @Get()
  @ApiOperation({
    summary: 'The events of sign-in, accounts and administration, newest first, one page',
    description:
      '30 per page; new events do not move the pages. Only the actions in `action`; events of households, shared data and exports are never listed. Events are kept for 180 days. Reading is not recorded.',
  })
  @ApiOkResponse({ type: AdminLogPageDto })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED') })
  @ApiResponse({ status: 401, ...problemResponse('UNAUTHENTICATED') })
  @ApiResponse({
    status: 403,
    ...problemResponse('FORBIDDEN: not the administrator of this instance.'),
  })
  list(@Query() query: AdminLogQueryDto): Promise<AdminLogPageDto> {
    return this.log.list(query);
  }
}
