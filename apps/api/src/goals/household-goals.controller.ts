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
    description:
      'The device creates the id, so the same request can be sent again: it answers 200 with the stored goal as long as no value has changed. A member who cannot see the accounts cannot choose one and so adds no goal.',
  })
  @ApiCreatedResponse({ type: GoalDto })
  @ApiOkResponse({ type: GoalDto, description: 'The same request was received before.' })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field errors `id: CLIENT_ID_OUT_OF_WINDOW`, `name: GOAL_NAME_TAKEN`, `accountId: ACCOUNT_UNKNOWN`.',
    ),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notVisible })
  @ApiResponse({
    status: 409,
    ...problemResponse(
      'ID_CONFLICT: the id is taken by another goal; GOAL_LIMIT_REACHED with `limit`.',
    ),
  })
  async createGoal(
    @CurrentHousehold() household: HouseholdContext,
    @Body() dto: GoalCreateRequestDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<GoalDto> {
    const { goal, created } = await this.goals.create(household, dto);
    response.status(created ? 201 : 200);
    return goal;
  }
}
