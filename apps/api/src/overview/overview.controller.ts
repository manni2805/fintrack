import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CurrentHousehold,
  HouseholdAction,
  type HouseholdContext,
} from '../households/access/household-access.js';
import { unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { OverviewResponseDto } from './dto/overview.dto.js';
import { OverviewService } from './overview.service.js';

/** The start page of a household (S01). */
@ApiTags('overview')
@ApiParam({ name: 'hid', format: 'uuid' })
@Controller('households/:hid/overview')
export class OverviewController {
  constructor(private readonly overview: OverviewService) {}

  /** Every member may ask; what they may not see is `null` in the answer. */
  @Get()
  @HouseholdAction('household.read')
  @ApiOperation({
    summary: 'Everything the start page of a household shows',
    description:
      'What is not shared with the member is `null`, never 0: the total balance without access to the accounts, everything else without access to the savings goals, the savings rates per month also without access to the rates. So is what the member has switched off (`pageViews` in the preferences); `sections` tells which, and `facts` are there in any case.',
  })
  @ApiOkResponse({ type: OverviewResponseDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({
    status: 404,
    ...problemResponse('NOT_FOUND: no such household, or the user is not a member.'),
  })
  getOverview(@CurrentHousehold() household: HouseholdContext): Promise<OverviewResponseDto> {
    return this.overview.read(household);
  }
}
