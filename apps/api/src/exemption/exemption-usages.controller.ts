import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CurrentRecord,
  RecordAction,
  type RecordContext,
} from '../households/access/record-access.js';
import { unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { ExemptionUsageDto } from './dto/usage.dto.js';
import { ExemptionUsagesService } from './exemption-usages.service.js';

export const usageNotFound = problemResponse(
  'NOT_FOUND: no such usage, a deleted one, or one of another household (never 403).',
);

/** One usage of an exemption order (B14). The short path finds the household from the usage. */
@ApiTags('exemption')
@ApiParam({ name: 'id', format: 'uuid' })
@Controller('exemption-usages/:id')
export class ExemptionUsagesController {
  constructor(private readonly usages: ExemptionUsagesService) {}

  @Get()
  @RecordAction('exemptionUsage', 'exemption.read')
  @ApiOperation({ summary: 'One usage of an exemption order' })
  @ApiOkResponse({ type: ExemptionUsageDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 404, ...usageNotFound })
  readUsage(@CurrentRecord() usage: RecordContext): Promise<ExemptionUsageDto> {
    return this.usages.read(usage);
  }
}
