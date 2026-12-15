import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CurrentRecord,
  RecordAction,
  type RecordContext,
} from '../households/access/record-access.js';
import { unauthenticated } from '../households/responses.js';
import { problemResponse } from '../openapi/problem-response.js';
import { BookingsService } from './bookings.service.js';
import { GoalCycleDto } from './dto/goal-cycle.dto.js';

/** The completed cycles of a repeating goal (S03, S04). */
@ApiTags('goals')
@ApiParam({ name: 'id', format: 'uuid' })
@Controller('goals/:id/cycles')
export class GoalCyclesController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  @RecordAction('goal', 'goals.read')
  @ApiOperation({
    summary: 'The completed cycles of a goal, newest first',
    description:
      'A payout that takes the last of the money of a repeating goal completes its cycle. The current cycle is not listed.',
  })
  @ApiOkResponse({ type: [GoalCycleDto] })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({
    status: 404,
    ...problemResponse(
      'NOT_FOUND: no such goal, or it is in a household whose goals the user cannot see (never 403).',
    ),
  })
  listGoalCycles(@CurrentRecord() goal: RecordContext): Promise<GoalCycleDto[]> {
    return this.bookings.cycles(goal);
  }
}
