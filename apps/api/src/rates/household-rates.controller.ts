import { GOALS_PER_HOUSEHOLD, RATES_PER_GOAL } from '@fintrack/shared';
import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CurrentHousehold,
  HouseholdAction,
  type HouseholdContext,
} from '../households/access/household-access.js';
import { unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { RateDto } from './dto/rate.dto.js';
import { RatesService } from './rates.service.js';

/** The savings rates of a household, for the filter of S08. */
@ApiTags('rates')
@ApiParam({ name: 'hid', format: 'uuid' })
@Controller('households/:hid/rates')
export class HouseholdRatesController {
  constructor(private readonly rates: RatesService) {}

  @Get()
  @HouseholdAction('goals.read', 'rates.read')
  @ApiOperation({
    summary: 'The savings rates of all goals: the active ones first, then the ended ones',
    description: `Each group by when the rate was made. Not paged: a filter needs all of them at once, and a household has at most ${GOALS_PER_HOUSEHOLD} savings goals with ${RATES_PER_GOAL} active rates each. Ended rates have no limit; they go with their goal.`,
  })
  @ApiOkResponse({ type: [RateDto] })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({
    status: 404,
    ...problemResponse(
      'NOT_FOUND: no such household, the user is not a member, or its goals or savings rates are not shared with them (never 403).',
    ),
  })
  listHouseholdRates(@CurrentHousehold() household: HouseholdContext): Promise<RateDto[]> {
    return this.rates.listAll(household);
  }
}
