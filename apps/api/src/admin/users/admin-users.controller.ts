import { Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { SignedIn, type SignedInSession } from '../../auth/session/auth.guard.js';
import { clientAddress } from '../../http/client-address.js';
import { problemResponse } from '../../openapi/problem-response.js';
import { AdminOnly } from '../admin-only.decorator.js';
import { AdminUserAccessService } from './admin-user-access.service.js';
import { AdminUserDto, AdminUserSummaryDto } from './admin-user.dto.js';
import { AdminUsersService } from './admin-users.service.js';
import { UserIdPipe } from './user-id.pipe.js';

const unauthenticated = problemResponse('UNAUTHENTICATED');
const notAdministrator = problemResponse('FORBIDDEN: not the administrator of this instance.');
const changeForbidden = problemResponse(
  'CSRF_INVALID. FORBIDDEN: not the administrator of this instance (any more), or the own account.',
);
const notFound = problemResponse('NOT_FOUND: no account has this id.');

/** The users of the instance, for its administrator (S31, S32, ADR 0030). */
@ApiTags('admin')
@AdminOnly()
@Controller('admin/users')
export class AdminUsersController {
  constructor(
    private readonly users: AdminUsersService,
    private readonly access: AdminUserAccessService,
  ) {}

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

  @Post(':userId/deactivate')
  @HttpCode(204)
  @ApiParam({ name: 'userId', format: 'uuid' })
  @ApiOperation({
    summary: 'Keep an account from being used',
    description:
      'Ends every session, pending sign-in and unused reset link. Data and memberships stay. Where nobody active looks after a shared household any more, the longest-standing active member becomes an admin as well. Repeating it changes nothing.',
  })
  @ApiNoContentResponse({ description: 'The account is deactivated.' })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...changeForbidden })
  @ApiResponse({ status: 404, ...notFound })
  deactivate(
    @Param('userId', UserIdPipe) userId: string,
    @SignedIn() admin: SignedInSession,
    @Req() request: Request,
  ): Promise<void> {
    return this.access.deactivate(userId, admin, clientAddress(request));
  }

  @Post(':userId/activate')
  @HttpCode(204)
  @ApiParam({ name: 'userId', format: 'uuid' })
  @ApiOperation({
    summary: 'Let a deactivated account sign in again',
    description:
      'No session and no link comes back, and nobody loses a role in a household. Repeating it changes nothing.',
  })
  @ApiNoContentResponse({ description: 'The account is active.' })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...changeForbidden })
  @ApiResponse({ status: 404, ...notFound })
  activate(
    @Param('userId', UserIdPipe) userId: string,
    @SignedIn() admin: SignedInSession,
    @Req() request: Request,
  ): Promise<void> {
    return this.access.activate(userId, admin, clientAddress(request));
  }

  @Post(':userId/sign-out')
  @HttpCode(204)
  @ApiParam({ name: 'userId', format: 'uuid' })
  @ApiOperation({
    summary: 'Sign somebody out on every device',
    description: 'Ends sign-ins that wait for a code as well. The person can sign in again.',
  })
  @ApiNoContentResponse({ description: 'The person is signed in nowhere.' })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...changeForbidden })
  @ApiResponse({ status: 404, ...notFound })
  signOut(
    @Param('userId', UserIdPipe) userId: string,
    @SignedIn() admin: SignedInSession,
    @Req() request: Request,
  ): Promise<void> {
    return this.access.signOut(userId, admin, clientAddress(request));
  }
}
