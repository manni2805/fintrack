import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch } from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { problemResponse } from '../openapi/problem-response.js';
import {
  CurrentHousehold,
  HouseholdAction,
  type HouseholdContext,
} from './access/household-access.js';
import { HouseholdMemberDto, MemberParamsDto, MemberUpdateRequestDto } from './dto/member.dto.js';
import { MembersService } from './members.service.js';
import { forbiddenResponse, notFoundResponse, unauthenticated } from './responses.js';

const lastAdminResponse = problemResponse(
  'LAST_ADMIN: the household would have members but no admin; make another member an admin first.',
);
const memberNotFound = problemResponse(
  'NOT_FOUND: no such household for the user, or the user id is not a member of it.',
);

/** Members of a household (S13, B22). */
@ApiTags('households')
@ApiParam({ name: 'hid', format: 'uuid' })
@Controller('households/:hid/members')
export class MembersController {
  constructor(private readonly members: MembersService) {}

  @Get()
  @HouseholdAction('members.read')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Members with role and permission, in the order they joined',
    description: 'E-mail addresses only for admins of the household.',
  })
  @ApiOkResponse({ type: [HouseholdMemberDto] })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 404, ...notFoundResponse })
  list(@CurrentHousehold() household: HouseholdContext): Promise<HouseholdMemberDto[]> {
    return this.members.list(household);
  }

  @Patch(':userId')
  @HouseholdAction('members.update')
  @ApiParam({ name: 'userId', format: 'uuid' })
  @ApiOperation({
    summary: 'Change role and permission of a member (admins)',
    description:
      'Only the fields sent change. "Make manager" adds an admin; the last admin cannot be demoted (409 LAST_ADMIN).',
  })
  @ApiOkResponse({ type: HouseholdMemberDto })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED') })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...memberNotFound })
  @ApiResponse({ status: 409, ...lastAdminResponse })
  update(
    @CurrentHousehold() household: HouseholdContext,
    @Param() params: MemberParamsDto,
    @Body() dto: MemberUpdateRequestDto,
  ): Promise<HouseholdMemberDto> {
    return this.members.update(household.userId, household.householdId, params.userId, dto);
  }

  @Delete(':userId')
  @HttpCode(204)
  @HouseholdAction('members.remove')
  @ApiParam({ name: 'userId', format: 'uuid' })
  @ApiOperation({
    summary: 'Remove a member (admins)',
    description:
      'Removing oneself is leaving, with the same rules (409 LAST_ADMIN). Accounts of the member stay without an owner.',
  })
  @ApiNoContentResponse({ description: 'Removed.' })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED: the user id is not a UUID.') })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...memberNotFound })
  @ApiResponse({ status: 409, ...lastAdminResponse })
  async remove(
    @CurrentHousehold() household: HouseholdContext,
    @Param() params: MemberParamsDto,
  ): Promise<void> {
    await this.members.remove(household.userId, household.householdId, params.userId);
  }
}
