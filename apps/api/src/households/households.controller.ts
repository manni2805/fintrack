import { Body, Controller, Delete, Get, Header, HttpCode, Patch, Post } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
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
import { MembersService } from './members.service.js';
import { HouseholdUpdateRequestDto } from './dto/household-update.dto.js';
import { csrfInvalid, forbiddenResponse, notFoundResponse, unauthenticated } from './responses.js';

/** The signed-in user's households (B17, B18, S13). */
@ApiTags('households')
@Controller('households')
export class HouseholdsController {
  constructor(
    private readonly households: HouseholdsService,
    private readonly members: MembersService,
  ) {}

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

  @Patch(':hid')
  @HouseholdAction('household.rename')
  @ApiParam({ name: 'hid', format: 'uuid' })
  @ApiOperation({
    summary: 'Rename a household, choose its time zone and switch sharing (admins)',
    description:
      'Only the fields sent change. The private household can be renamed and has a time zone, but its sharing cannot be switched off (403 FORBIDDEN).',
  })
  @ApiOkResponse({ type: HouseholdDetailDto })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field errors `name: HOUSEHOLD_NAME_TAKEN`, `timeZone: TIME_ZONE_UNKNOWN`.',
    ),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notFoundResponse })
  update(
    @CurrentHousehold() household: HouseholdContext,
    @Body() dto: HouseholdUpdateRequestDto,
  ): Promise<HouseholdDetailDto> {
    return this.households.update(household.userId, household.householdId, dto);
  }

  @Delete(':hid')
  @HttpCode(204)
  @HouseholdAction('household.dissolve')
  @ApiParam({ name: 'hid', format: 'uuid' })
  @ApiOperation({
    summary: 'Dissolve a shared household (admins)',
    description:
      'Deletes the household with its memberships, invitations and accounts. Never the private household (403 FORBIDDEN).',
  })
  @ApiNoContentResponse({ description: 'Dissolved.' })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notFoundResponse })
  async dissolve(@CurrentHousehold() household: HouseholdContext): Promise<void> {
    await this.households.dissolve(household.userId, household.householdId);
  }
  @Post(':hid/leave')
  @HttpCode(204)
  @HouseholdAction('household.leave')
  @ApiParam({ name: 'hid', format: 'uuid' })
  @ApiOperation({
    summary: 'Leave a shared household',
    description:
      'Never the private household (403 FORBIDDEN). The last admin must make someone else an admin first (409 LAST_ADMIN); the last member leaving deletes the household. Accounts of the user stay in it without an owner.',
  })
  @ApiNoContentResponse({ description: 'Left.' })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notFoundResponse })
  @ApiResponse({
    status: 409,
    ...problemResponse('LAST_ADMIN: other members remain and none of them is an admin.'),
  })
  async leave(@CurrentHousehold() household: HouseholdContext): Promise<void> {
    await this.members.leave(household.userId, household.householdId);
  }
}
