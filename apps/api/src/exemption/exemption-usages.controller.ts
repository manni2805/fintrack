import { Body, Controller, Delete, Get, HttpCode, Patch, Post } from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  CurrentRecord,
  RecordAction,
  type RecordContext,
} from '../households/access/record-access.js';
import { csrfInvalid, unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { ExemptionUsageDto, ExemptionUsageUpdateRequestDto } from './dto/usage.dto.js';
import { ExemptionUsagesService } from './exemption-usages.service.js';

export const usageNotFound = problemResponse(
  'NOT_FOUND: no such usage, a deleted one, or one the user cannot read (never 403); a change by anyone but the managing user.',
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

  @Patch()
  @RecordAction('exemptionUsage', 'exemption.write')
  @ApiOperation({
    summary: 'Change the amount, day, note or account of a usage',
    description: 'Only the fields sent change; `null` removes the note or the account.',
  })
  @ApiOkResponse({ type: ExemptionUsageDto })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field errors `usageDate: USAGE_DATE_OUTSIDE_TAX_YEAR`, `usageDate: DATE_IN_FUTURE`, `accountId: ACCOUNT_UNKNOWN`.',
    ),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 404, ...usageNotFound })
  @ApiResponse({
    status: 422,
    ...problemResponse(
      'EXEMPTION_ORDER_EXCEEDED with `orderCents` and `usedCents` (the other active usages of the order).',
    ),
  })
  updateUsage(
    @CurrentRecord() usage: RecordContext,
    @Body() dto: ExemptionUsageUpdateRequestDto,
  ): Promise<ExemptionUsageDto> {
    return this.usages.update(usage, dto);
  }

  @Delete()
  @HttpCode(204)
  @RecordAction('exemptionUsage', 'exemption.write')
  @ApiOperation({
    summary: 'Delete a usage',
    description: 'It can be restored for 10 minutes (“Undo”) and is purged after a day.',
  })
  @ApiNoContentResponse()
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 404, ...usageNotFound })
  deleteUsage(@CurrentRecord() usage: RecordContext): Promise<void> {
    return this.usages.delete(usage);
  }

  @Post('restore')
  @HttpCode(200)
  @RecordAction('restorableExemptionUsage', 'exemption.write')
  @ApiOperation({
    summary: 'Undo the delete of a usage within 10 minutes',
    description: 'A usage that is not deleted is answered as it is. No body.',
  })
  @ApiOkResponse({ type: ExemptionUsageDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({
    status: 404,
    ...problemResponse('NOT_FOUND: no such usage, a purged one, or one of another household.'),
  })
  @ApiResponse({
    status: 409,
    ...problemResponse(
      'RESTORE_WINDOW_ENDED with `minutes`; RESTORE_NOT_POSSIBLE: the usage no longer fits the order.',
    ),
  })
  restoreUsage(@CurrentRecord() usage: RecordContext): Promise<ExemptionUsageDto> {
    return this.usages.restore(usage);
  }
}
