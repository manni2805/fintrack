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
import { forbiddenResponse, unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { GoalDto, GoalUpdateRequestDto } from './dto/goal.dto.js';
import { GoalsService } from './goals.service.js';

const notFound = problemResponse(
  'NOT_FOUND: no such goal, or it is in a household whose goals the user cannot see (never 403).',
);

/** One savings goal (S03, B02). The short path finds the household from the goal (ADR 0011). */
@ApiTags('goals')
@ApiParam({ name: 'id', format: 'uuid' })
@Controller('goals/:id')
export class GoalsController {
  constructor(private readonly goals: GoalsService) {}

  @Get()
  @RecordAction('goal', 'goals.read')
  @ApiOperation({ summary: 'One savings goal' })
  @ApiOkResponse({ type: GoalDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 404, ...notFound })
  readGoal(@CurrentRecord() goal: RecordContext): Promise<GoalDto> {
    return this.goals.read(goal);
  }

  @Patch()
  @RecordAction('goal', 'goals.write')
  @ApiOperation({
    summary: 'Edit a savings goal (admins and members who can edit)',
    description:
      'Only the fields sent change. A member who cannot see the accounts leaves `accountId` out.',
  })
  @ApiOkResponse({ type: GoalDto })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field errors `name: GOAL_NAME_TAKEN`, `accountId: ACCOUNT_UNKNOWN`.',
    ),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notFound })
  updateGoal(
    @CurrentRecord() goal: RecordContext,
    @Body() dto: GoalUpdateRequestDto,
  ): Promise<GoalDto> {
    return this.goals.update(goal, dto);
  }

  @Delete()
  @HttpCode(204)
  @RecordAction('goal', 'goals.write')
  @ApiOperation({ summary: 'Delete a savings goal for good (admins and members who can edit)' })
  @ApiNoContentResponse()
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notFound })
  deleteGoal(@CurrentRecord() goal: RecordContext): Promise<void> {
    return this.goals.delete(goal);
  }
}
