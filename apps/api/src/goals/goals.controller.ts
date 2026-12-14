import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CurrentRecord,
  RecordAction,
  type RecordContext,
} from '../households/access/record-access.js';
import { unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { GoalDto } from './dto/goal.dto.js';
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
}
