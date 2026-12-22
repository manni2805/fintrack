import { Controller, Get, Param } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { problemResponse } from '../../openapi/problem-response.js';
import { AdminOnly } from '../admin-only.decorator.js';
import { AdminUserDto, AdminUserSummaryDto } from './admin-user.dto.js';
import { AdminUsersService } from './admin-users.service.js';
import { UserIdPipe } from './user-id.pipe.js';

const unauthenticated = problemResponse('UNAUTHENTICATED');
const notAdministrator = problemResponse('FORBIDDEN: not the administrator of this instance.');
const notFound = problemResponse('NOT_FOUND: no account has this id.');

/** The users of the instance, for its administrator (S31, S32, ADR 0030). */
@ApiTags('admin')
@AdminOnly()
@Controller('admin/users')
export class AdminUsersController {
  constructor(private readonly users: AdminUsersService) {}

  @Get()
  @ApiOperation({
    summary: 'Every account of the instance',
    description:
      'The active ones first, then in the order they were created. All of them at once: the app searches and sorts, so no name gets into an access log.',
  })
  @ApiOkResponse({ type: AdminUserSummaryDto, isArray: true })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...notAdministrator })
  list(): Promise<AdminUserSummaryDto[]> {
    return this.users.list();
  }

  @Get(':userId')
  @ApiParam({ name: 'userId', format: 'uuid' })
  @ApiOperation({ summary: 'One account' })
  @ApiOkResponse({ type: AdminUserDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...notAdministrator })
  @ApiResponse({ status: 404, ...notFound })
  get(@Param('userId', UserIdPipe) userId: string): Promise<AdminUserDto> {
    return this.users.get(userId);
  }
}
