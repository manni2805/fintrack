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

/** The savings goals that use an account (S07). */
@ApiTags('goals')
@ApiParam({ name: 'id', format: 'uuid' })
@Controller('accounts/:id/goals')
export class AccountGoalsController {
  constructor(private readonly goals: GoalsService) {}

  @Get()
  @RecordAction('account', 'accounts.read', 'goals.read')
  @ApiOperation({
    summary: 'The savings goals that use the account, in the order of the list of all goals',
  })
  @ApiOkResponse({ type: [GoalDto] })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({
    status: 404,
    ...problemResponse(
      'NOT_FOUND: no such account, or the user cannot see the accounts or the goals of its household.',
    ),
  })
  listAccountGoals(@CurrentRecord() account: RecordContext): Promise<GoalDto[]> {
    return this.goals.list(account, account.recordId);
  }
}
