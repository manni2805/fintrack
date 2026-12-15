import { Body, Controller, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CurrentRecord,
  RecordAction,
  type RecordContext,
} from '../households/access/record-access.js';
import { forbiddenResponse, unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { RateUpdateRequestDto, RateWriteResponseDto } from './dto/rate.dto.js';
import { RatesService } from './rates.service.js';

const notFound = problemResponse(
  'NOT_FOUND: no such rate, or it is in a household whose goals or savings rates the user cannot see (never 403).',
);

/** One savings rate (B07). The short path finds the household from the rate (ADR 0011). */
@ApiTags('rates')
@ApiParam({ name: 'id', format: 'uuid' })
@Controller('rates/:id')
export class RatesController {
  constructor(private readonly rates: RatesService) {}

  @Patch()
  @RecordAction('rate', 'goals.read', 'rates.write')
  @ApiOperation({
    summary: 'Edit a savings rate (admins and members who can edit)',
    description:
      'Only the fields sent change. The bookings made so far stay, and so does `executedCount`; a past date is never booked again. What is due up to today under the new values is booked at once, and an end rule that is met now ends the rate.',
  })
  @ApiOkResponse({ type: RateWriteResponseDto })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field errors `startDate: DATE_IN_PAST` (a changed start date only), `endRule.date: END_BEFORE_START`, `endRule.count: COUNT_BELOW_EXECUTED` with `executedCount`.',
    ),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notFound })
  @ApiResponse({ status: 409, ...problemResponse('RATE_ENDED: an ended rate cannot be edited.') })
  updateRate(
    @CurrentRecord() rate: RecordContext,
    @Body() dto: RateUpdateRequestDto,
  ): Promise<RateWriteResponseDto> {
    return this.rates.update(rate, dto);
  }

  @Post('end')
  @HttpCode(200)
  @RecordAction('rate', 'goals.read', 'rates.write')
  @ApiOperation({
    summary: 'End a savings rate (admins and members who can edit)',
    description:
      'It books nothing more from today on; its bookings stay. An ended rate is answered as it is and cannot be started again.',
  })
  @ApiOkResponse({ type: RateWriteResponseDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notFound })
  endRate(@CurrentRecord() rate: RecordContext): Promise<RateWriteResponseDto> {
    return this.rates.end(rate);
  }
}
