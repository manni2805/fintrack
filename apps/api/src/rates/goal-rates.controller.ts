import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CurrentRecord,
  RecordAction,
  type RecordContext,
} from '../households/access/record-access.js';
import { unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { RateDto } from './dto/rate.dto.js';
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
}
