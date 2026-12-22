import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { problemResponse } from '../../openapi/problem-response.js';
import { AdminOnly } from '../admin-only.decorator.js';
import { AdminLogPageDto } from './admin-log.dto.js';
import { AdminLogService } from './admin-log.service.js';

/** The log of sign-ins, accounts and the administration (S35, B37, ADR 0030). */
@ApiTags('admin')
@AdminOnly()
@Controller('admin/audit-events')
export class AdminLogController {
  constructor(private readonly log: AdminLogService) {}

  @Get()
  @ApiOperation({
    summary: 'The newest events of sign-in, accounts and administration',
    description:
      'At most 30. Only the actions in `action`; events of households, shared data and exports are never listed. Events are kept for 180 days. Reading is not recorded.',
  })
  @ApiOkResponse({ type: AdminLogPageDto })
  @ApiResponse({ status: 401, ...problemResponse('UNAUTHENTICATED') })
  @ApiResponse({
    status: 403,
    ...problemResponse('FORBIDDEN: not the administrator of this instance.'),
  })
  list(): Promise<AdminLogPageDto> {
    return this.log.list();
  }
}
