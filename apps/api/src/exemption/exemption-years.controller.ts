import { Body, Controller, Delete, Get, HttpCode, Patch } from '@nestjs/common';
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
import { ExemptionYearDetailDto, ExemptionYearUpdateRequestDto } from './dto/exemption.dto.js';
import { ExemptionYearsService } from './exemption-years.service.js';

export const yearNotFound = problemResponse(
  'NOT_FOUND: no such exemption year, or one of another household (never 403).',
);

/** One exemption year (S09, B15). The short path finds the household from the year (ADR 0011). */
@ApiTags('exemption')
@ApiParam({ name: 'id', format: 'uuid' })
@Controller('exemption-years/:id')
export class ExemptionYearsController {
  constructor(private readonly years: ExemptionYearsService) {}

  @Get()
  @RecordAction('exemptionYear', 'exemption.read')
  @ApiOperation({
    summary: 'One exemption year with its orders and allowance',
    description: 'Without usage sums for now; they come with the usages.',
  })
  @ApiOkResponse({ type: ExemptionYearDetailDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 404, ...yearNotFound })
  readYear(@CurrentRecord() year: RecordContext): Promise<ExemptionYearDetailDto> {
    return this.years.read(year);
  }

  @Patch()
  @RecordAction('exemptionYear', 'exemption.write')
  @ApiOperation({
    summary: 'Change the assessment: one person (single) or two (joint)',
    description:
      'The year moves with its orders to the holder of the persons, found or created. Joint assessment is refused while the partner has an own year of the tax year (no merge, ADR 0027); single assessment only while the orders fit its allowance. The same persons change nothing.',
  })
  @ApiOkResponse({ type: ExemptionYearDetailDto })
  @ApiResponse({
    status: 400,
    ...problemResponse('VALIDATION_FAILED; field error `personIds: PERSON_UNKNOWN`.'),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 404, ...yearNotFound })
  @ApiResponse({
    status: 409,
    ...problemResponse('EXEMPTION_PARTNER_HAS_YEAR: delete the partner’s year first.'),
  })
  @ApiResponse({
    status: 422,
    ...problemResponse(
      'EXEMPTION_ALLOWANCE_EXCEEDED with `allowanceCents` (the new allowance) and `distributedCents` (the sum of the orders).',
    ),
  })
  assessYear(
    @CurrentRecord() year: RecordContext,
    @Body() dto: ExemptionYearUpdateRequestDto,
  ): Promise<ExemptionYearDetailDto> {
    return this.years.assess(year, dto.personIds);
  }

  @Delete()
  @HttpCode(204)
  @RecordAction('exemptionYear', 'exemption.write')
  @ApiOperation({
    summary: 'Delete an exemption year without orders',
    description: 'For good, without undo. The holder stays.',
  })
  @ApiNoContentResponse()
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 404, ...yearNotFound })
  @ApiResponse({
    status: 409,
    ...problemResponse('EXEMPTION_YEAR_HAS_ORDERS: delete the orders first.'),
  })
  deleteYear(@CurrentRecord() year: RecordContext): Promise<void> {
    return this.years.delete(year);
  }
}
