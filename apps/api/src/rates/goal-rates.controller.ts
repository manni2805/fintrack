import { Body, Controller, Get, Post, Res } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import {
  CurrentRecord,
  RecordAction,
  type RecordContext,
} from '../households/access/record-access.js';
import { forbiddenResponse, unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { RateCreateRequestDto, RateDto, RateWriteResponseDto } from './dto/rate.dto.js';
import { RatesService } from './rates.service.js';

const notFound = problemResponse(
  'NOT_FOUND: no such goal, or it is in a household whose goals or savings rates the user cannot see (never 403).',
);

/** The savings rates of a goal (S03, B06). The short path finds the household from the goal. */
@ApiTags('rates')
@ApiParam({ name: 'id', format: 'uuid' })
@Controller('goals/:id/rates')
export class GoalRatesController {
  constructor(private readonly rates: RatesService) {}

  @Get()
  @RecordAction('goal', 'goals.read', 'rates.read')
  @ApiOperation({
    summary: 'The savings rates of a goal: the active ones first, then the ended ones',
    description: 'Each group by when the rate was made. Not paged: a goal has few rates.',
  })
  @ApiOkResponse({ type: [RateDto] })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 404, ...notFound })
  listGoalRates(@CurrentRecord() goal: RecordContext): Promise<RateDto[]> {
    return this.rates.list(goal);
  }

  @Post()
  @RecordAction('goal', 'goals.read', 'rates.write')
  @ApiOperation({
    summary: 'Add a savings rate to a goal (admins and members who can edit)',
    description:
      'A deposit of `amountCents` on every date of the rhythm from `startDate`, booked by the server every morning (ADR 0025). A start date of today is booked at once. The device creates the id, so the same request can be sent again, also on a later day: it answers 200 with the stored rate as long as no value has changed.',
  })
  @ApiCreatedResponse({ type: RateWriteResponseDto })
  @ApiOkResponse({
    type: RateWriteResponseDto,
    description: 'The same request was received before.',
  })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field errors `id: CLIENT_ID_OUT_OF_WINDOW`, `startDate: DATE_IN_PAST`, `endRule.date: END_BEFORE_START`.',
    ),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notFound })
  @ApiResponse({
    status: 409,
    ...problemResponse(
      'ID_CONFLICT: the id is taken by another rate; RATE_LIMIT_REACHED with `limit`: the goal has 10 active rates.',
    ),
  })
  async createRate(
    @CurrentRecord() goal: RecordContext,
    @Body() dto: RateCreateRequestDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<RateWriteResponseDto> {
    const { response: body, created } = await this.rates.create(goal, dto);
    response.status(created ? 201 : 200);
    return body;
  }
}
