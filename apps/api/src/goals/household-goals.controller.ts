import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CurrentHousehold,
  HouseholdAction,
  type HouseholdContext,
} from '../households/access/household-access.js';
import { unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { GoalDto } from './dto/goal.dto.js';
import { GoalsService } from './goals.service.js';

const notVisible = problemResponse(
  'NOT_FOUND: no such household, the user is not a member, or goals are not shared with them.',
);

/** The savings goals of a household (S02, B01). */
@ApiTags('goals')
@ApiParam({ name: 'hid', format: 'uuid' })
@Controller('households/:hid/goals')
export class HouseholdGoalsController {
  constructor(private readonly goals: GoalsService) {}

  @Get()
  @HouseholdAction('goals.read')
  @ApiOperation({
    summary: 'All savings goals by due date, those without a date last, then by name',
    description: 'Not paged: a household has at most 100 savings goals.',
  })
  @ApiOkResponse({ type: [GoalDto] })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 404, ...notVisible })
  listGoals(@CurrentHousehold() household: HouseholdContext): Promise<GoalDto[]> {
    return this.goals.list(household);
  }
}
