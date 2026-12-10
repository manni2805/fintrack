import { Body, Controller, Get, Header, Post } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { SignedIn, type SignedInSession } from '../auth/session/auth.guard.js';
import { problemResponse } from '../openapi/problem-response.js';
import {
  CurrentHousehold,
  HouseholdAction,
  type HouseholdContext,
} from './access/household-access.js';
import {
  HouseholdCreateRequestDto,
  HouseholdDetailDto,
  HouseholdSummaryDto,
} from './dto/household.dto.js';
import { HouseholdsService } from './households.service.js';
import { csrfInvalid, notFoundResponse, unauthenticated } from './responses.js';

/** The signed-in user's households (B17, B18, S13). */
@ApiTags('households')
@Controller('households')
export class HouseholdsController {
  constructor(private readonly households: HouseholdsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'The own households with role and member count, private first' })
  @ApiOkResponse({ type: [HouseholdSummaryDto] })
  @ApiResponse({ status: 401, ...unauthenticated })
  list(@SignedIn() session: SignedInSession): Promise<HouseholdSummaryDto[]> {
    return this.households.list(session.userId);
  }

  @Post()
  @ApiOperation({
    summary: 'Create a shared household',
    description: 'The creator becomes its admin (with `canEdit`); it becomes the active household.',
  })
  @ApiCreatedResponse({ type: HouseholdDetailDto })
  @ApiResponse({
    status: 400,
    ...problemResponse('VALIDATION_FAILED; field error `name: HOUSEHOLD_NAME_TAKEN`.'),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  create(
    @SignedIn() session: SignedInSession,
    @Body() dto: HouseholdCreateRequestDto,
  ): Promise<HouseholdDetailDto> {
    return this.households.create(session.userId, dto.name);
  }

  @Get(':hid')
  @ApiParam({ name: 'hid', format: 'uuid' })
  @HouseholdAction('household.read')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'A household with its sharing switches and the own role' })
  @ApiOkResponse({ type: HouseholdDetailDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 404, ...notFoundResponse })
  detail(@CurrentHousehold() household: HouseholdContext): Promise<HouseholdDetailDto> {
    return this.households.detail(household.userId, household.householdId);
  }
}
