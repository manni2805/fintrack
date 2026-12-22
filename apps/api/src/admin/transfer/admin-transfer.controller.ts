import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiNoContentResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { SignedIn, type SignedInSession } from '../../auth/session/auth.guard.js';
import { SessionService, setSessionCookie } from '../../auth/session/session.service.js';
import { problemResponse } from '../../openapi/problem-response.js';
import { AdminOnly } from '../admin-only.decorator.js';
import { AdminTransferRequestDto } from './admin-transfer.dto.js';
import { AdminTransferService } from './admin-transfer.service.js';

/** Passing the role of the administrator on (B38, ADR 0030). */
@ApiTags('admin')
@AdminOnly()
@Controller('admin/transfer')
export class AdminTransferController {
  constructor(
    private readonly transfers: AdminTransferService,
    private readonly sessions: SessionService,
  ) {}

  @Post()
  @HttpCode(204)
  @ApiOperation({
    summary: 'Give the role of the administrator to somebody else',
    description:
      'Needs the current password and a valid code, or a recovery code. The person becomes the administrator at once and both are told in the app. Replaces this session: a new `__Host-fintrack_session` is set, fetch the new CSRF token afterwards. All other sessions of both stay.',
  })
  @ApiNoContentResponse({ description: 'The role has moved; new session cookie set.' })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED. `userId`: `IS_UUID`; `currentPassword`: `CURRENT_PASSWORD_INCORRECT`; `code`: `IS_STRING` if it is missing, `MFA_CODE_INVALID` once the password is right.',
    ),
  })
  @ApiResponse({
    status: 401,
    ...problemResponse(
      'UNAUTHENTICATED: not signed in, or the session ended while the password was checked.',
    ),
  })
  @ApiResponse({
    status: 403,
    ...problemResponse(
      'CSRF_INVALID. FORBIDDEN: not the administrator of this instance (any more).',
    ),
  })
  @ApiResponse({
    status: 409,
    ...problemResponse(
      'MFA_NOT_ENABLED: the administrator has no second factor. TRANSFER_TARGET_INVALID: no such account, the own one, deactivated, or without a confirmed second factor. Neither counts as an attempt.',
    ),
  })
  @ApiResponse({
    status: 429,
    ...problemResponse('RATE_LIMITED: too many wrong passwords or codes, or too many requests.'),
  })
  async transfer(
    @Body() dto: AdminTransferRequestDto,
    @SignedIn() admin: SignedInSession,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const next = await this.transfers.transfer(dto, admin, request);
    setSessionCookie(response, next);
    this.sessions.replaceCurrent(request, next);
  }
}
