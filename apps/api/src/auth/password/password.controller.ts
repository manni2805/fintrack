import { Body, Controller, HttpCode, Post, Put, Req, Res } from '@nestjs/common';
import { ApiNoContentResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { problemResponse } from '../../openapi/problem-response.js';
import { PasswordChangeRequestDto } from '../dto/password-change-request.dto.js';
import { PasswordForgotRequestDto } from '../dto/password-forgot-request.dto.js';
import { PasswordResetRequestDto } from '../dto/password-reset-request.dto.js';
import { SignedIn, type SignedInSession } from '../session/auth.guard.js';
import { Public } from '../session/public.decorator.js';
import { SessionService, setSessionCookie } from '../session/session.service.js';
import { PasswordChangeService } from './password-change.service.js';
import { PasswordForgotService } from './password-forgot.service.js';
import { PasswordResetService } from './password-reset.service.js';

/**
 * Password change, reset by mail (`forgot`, only with SMTP) and reset with a link. Without SMTP the
 * instance admin creates the link with the CLI (ADR 0001).
 */
@ApiTags('auth')
@Controller('auth/password')
export class PasswordController {
  constructor(
    private readonly resets: PasswordResetService,
    private readonly changes: PasswordChangeService,
    private readonly forgotten: PasswordForgotService,
    private readonly sessions: SessionService,
  ) {}

  @Put()
  @HttpCode(204)
  @ApiOperation({
    summary: 'Change the own password',
    description:
      'Needs the current password. Ends every other session and replaces this one: a new `__Host-fintrack_session` is set, fetch the new CSRF token afterwards.',
  })
  @ApiNoContentResponse({ description: 'Password changed; new session cookie set.' })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field errors currentPassword CURRENT_PASSWORD_INCORRECT and newPassword PASSWORD_TOO_SHORT, PASSWORD_TOO_LONG, PASSWORD_TOO_COMMON, reported together.',
    ),
  })
  @ApiResponse({ status: 401, ...problemResponse('UNAUTHENTICATED') })
  @ApiResponse({ status: 403, ...problemResponse('CSRF_INVALID') })
  @ApiResponse({ status: 429, ...problemResponse('RATE_LIMITED, with Retry-After.') })
  async change(
    @Body() dto: PasswordChangeRequestDto,
    @SignedIn() session: SignedInSession,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const started = await this.changes.change(dto, session, request);
    setSessionCookie(response, started);
    this.sessions.replaceCurrent(request, started);
  }

  @Public()
  @Post('forgot')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Request a reset link by mail (only with SMTP)',
    description:
      'Public; needs the CSRF token of a pre-session. Always 204 for a valid address, whether an account exists or not; the link (30 minutes, single use, replaces an older unused mailed one but never a link from the admin or the CLI) is mailed to the account after the response. Without SMTP: 400 with the field error `email: MAIL_DISABLED`.',
  })
  @ApiNoContentResponse({ description: 'Accepted; a mail follows if the address has an account.' })
  @ApiResponse({
    status: 400,
    ...problemResponse('VALIDATION_FAILED; field errors on email, MAIL_DISABLED without SMTP.'),
  })
  @ApiResponse({ status: 403, ...problemResponse('CSRF_INVALID') })
  @ApiResponse({
    status: 429,
    ...problemResponse('RATE_LIMITED per client address or per e-mail address, with Retry-After.'),
  })
  async forgot(@Body() dto: PasswordForgotRequestDto, @Req() request: Request): Promise<void> {
    await this.forgotten.request(dto, request);
  }

  @Public()
  @Post('reset')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Set a new password with a reset link',
    description:
      'Public; needs the CSRF token of a pre-session. Uses up the link and ends every session of the user; sign in afterwards.',
  })
  @ApiNoContentResponse({ description: 'Password set; every session of the user ended.' })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; password field errors PASSWORD_TOO_SHORT, PASSWORD_TOO_LONG, PASSWORD_TOO_COMMON.',
    ),
  })
  @ApiResponse({ status: 403, ...problemResponse('CSRF_INVALID') })
  @ApiResponse({
    status: 404,
    ...problemResponse('RESET_TOKEN_INVALID: unknown, expired, used or replaced (all alike).'),
  })
  @ApiResponse({ status: 429, ...problemResponse('RATE_LIMITED, with Retry-After.') })
  async reset(@Body() dto: PasswordResetRequestDto, @Req() request: Request): Promise<void> {
    await this.resets.reset(dto, request);
  }
}
