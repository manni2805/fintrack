import { Controller, Get, Header } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CurrentHousehold,
  HouseholdAction,
  type HouseholdContext,
} from './access/household-access.js';
import { HouseholdMemberDto } from './dto/member.dto.js';
import { MembersService } from './members.service.js';
import { notFoundResponse, unauthenticated } from './responses.js';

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
}
