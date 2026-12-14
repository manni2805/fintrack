import { Body, Controller, Get, Post } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  CurrentHousehold,
  HouseholdAction,
  type HouseholdContext,
} from '../households/access/household-access.js';
import { forbiddenResponse, unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { GoalCreateRequestDto, GoalDto } from './dto/goal.dto.js';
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

  @Post()
  @HouseholdAction('goals.write')
  @ApiOperation({
    summary: 'Add a savings goal',
    description: 'A member who cannot see the accounts cannot choose one and so adds no goal.',
  })
  @ApiCreatedResponse({ type: GoalDto })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field errors `id: CLIENT_ID_OUT_OF_WINDOW`, `name: GOAL_NAME_TAKEN`, `accountId: ACCOUNT_UNKNOWN`.',
    ),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notVisible })
  createGoal(
    @CurrentHousehold() household: HouseholdContext,
    @Body() dto: GoalCreateRequestDto,
  ): Promise<GoalDto> {
    return this.goals.create(household, dto);
  }
}
