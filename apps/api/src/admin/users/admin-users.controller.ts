import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { IdentityProofRequestDto } from '../../auth/proof/identity-proof-request.dto.js';
import { SignedIn, type SignedInSession } from '../../auth/session/auth.guard.js';
import { clientAddress } from '../../http/client-address.js';
import { problemResponse } from '../../openapi/problem-response.js';
import { AdminOnly } from '../admin-only.decorator.js';
import { AdminUserAccessService } from './admin-user-access.service.js';
import { AdminUserCredentialsService } from './admin-user-credentials.service.js';
import { AdminUserDeletionService } from './admin-user-deletion.service.js';
import { AdminPasswordLinkDto, AdminUserDto, AdminUserSummaryDto } from './admin-user.dto.js';
import { AdminUsersService } from './admin-users.service.js';
import { UserIdPipe } from './user-id.pipe.js';

const unauthenticated = problemResponse('UNAUTHENTICATED');
const notAdministrator = problemResponse('FORBIDDEN: not the administrator of this instance.');
const changeForbidden = problemResponse(
  'CSRF_INVALID. FORBIDDEN: not the administrator of this instance (any more), or the own account.',
);
const notFound = problemResponse('NOT_FOUND: no account has this id.');
const proofRefused = problemResponse(
  'VALIDATION_FAILED. `currentPassword`: `CURRENT_PASSWORD_INCORRECT`; `code`: `IS_STRING` if the administrator has a second factor and it is missing, `MFA_CODE_INVALID`.',
);
const endedMeanwhile = problemResponse(
  'UNAUTHENTICATED: not signed in, or the session ended while the password was checked.',
);
const tooManyProofs = problemResponse(
  'RATE_LIMITED: too many wrong passwords or codes, or too many requests.',
);

/** The users of the instance, for its administrator (S31, S32, ADR 0030). */
@ApiTags('admin')
@AdminOnly()
@Controller('admin/users')
export class AdminUsersController {
  constructor(
    private readonly users: AdminUsersService,
    private readonly access: AdminUserAccessService,
    private readonly credentials: AdminUserCredentialsService,
    private readonly deletion: AdminUserDeletionService,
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
      'Ends every session, pending sign-in and unused reset link, and revokes the open household invitations the person sent. Data and memberships stay. Where nobody active looks after a shared household any more, the longest-standing active member becomes an admin as well. Repeating it changes nothing.',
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
      'No session, no link and no invitation comes back, and nobody loses a role in a household. In a shared household that nobody active looks after, the person becomes an admin. Repeating it changes nothing.',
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

  @Post(':userId/password-reset-link')
  @ApiParam({ name: 'userId', format: 'uuid' })
  @ApiOperation({
    summary: 'Create a one-time link to set a new password',
    description:
      'For 24 hours, to pass on in person or by another channel; it replaces an older one of the administrator. The current password keeps working until then. The person is told in the app and, with SMTP, by mail.',
  })
  @ApiCreatedResponse({ type: AdminPasswordLinkDto })
  @ApiResponse({ status: 400, ...proofRefused })
  @ApiResponse({ status: 401, ...endedMeanwhile })
  @ApiResponse({ status: 403, ...changeForbidden })
  @ApiResponse({ status: 404, ...notFound })
  @ApiResponse({
    status: 409,
    ...problemResponse(
      'USER_DEACTIVATED: activate the account first. USER_HAS_NO_PASSWORD: there is none to reset.',
    ),
  })
  @ApiResponse({ status: 429, ...tooManyProofs })
  async createPasswordLink(
    @Param('userId', UserIdPipe) userId: string,
    @Body() proof: IdentityProofRequestDto,
    @SignedIn() admin: SignedInSession,
    @Req() request: Request,
  ): Promise<AdminPasswordLinkDto> {
    const ip = clientAddress(request);
    const created = await this.credentials.createPasswordLink({ userId, admin, proof, ip });
    return { link: created.link, expiresAt: created.expiresAt.toISOString() };
  }

  @Post(':userId/mfa-reset')
  @HttpCode(204)
  @ApiParam({ name: 'userId', format: 'uuid' })
  @ApiOperation({
    summary: 'Remove the second factor of somebody who lost it',
    description:
      'Removes authenticator and recovery codes and ends every session. The password stays. The person is told in the app and, with SMTP, by mail.',
  })
  @ApiNoContentResponse({ description: 'The password alone is enough to sign in.' })
  @ApiResponse({ status: 400, ...proofRefused })
  @ApiResponse({ status: 401, ...endedMeanwhile })
  @ApiResponse({ status: 403, ...changeForbidden })
  @ApiResponse({ status: 404, ...notFound })
  @ApiResponse({ status: 409, ...problemResponse('MFA_NOT_ENABLED') })
  @ApiResponse({ status: 429, ...tooManyProofs })
  resetSecondFactor(
    @Param('userId', UserIdPipe) userId: string,
    @Body() proof: IdentityProofRequestDto,
    @SignedIn() admin: SignedInSession,
    @Req() request: Request,
  ): Promise<void> {
    const ip = clientAddress(request);
    return this.credentials.resetSecondFactor({ userId, admin, proof, ip });
  }

  @Post(':userId/deletion')
  @HttpCode(204)
  @ApiParam({ name: 'userId', format: 'uuid' })
  @ApiOperation({
    summary: 'Delete the account of somebody else for good',
    description:
      'Cannot be undone, and has the same result as when the person does it (`POST /api/auth/account/deletion`): the private household goes with everything in it, records in shared households stay without a name.',
  })
  @ApiNoContentResponse({ description: 'The account is gone.' })
  @ApiResponse({ status: 400, ...proofRefused })
  @ApiResponse({ status: 401, ...endedMeanwhile })
  @ApiResponse({ status: 403, ...changeForbidden })
  @ApiResponse({ status: 404, ...notFound })
  @ApiResponse({ status: 429, ...tooManyProofs })
  delete(
    @Param('userId', UserIdPipe) userId: string,
    @Body() proof: IdentityProofRequestDto,
    @SignedIn() admin: SignedInSession,
    @Req() request: Request,
  ): Promise<void> {
    return this.deletion.delete({ userId, admin, proof, ip: clientAddress(request) });
  }
}
