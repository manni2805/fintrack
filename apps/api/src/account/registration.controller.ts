import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiNoContentResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../auth/session/public.decorator.js';
import { SessionService, setSessionCookie } from '../auth/session/session.service.js';
import { problemResponse } from '../openapi/problem-response.js';
import { RegisterRequestDto } from './dto/register-request.dto.js';
import { RegistrationService } from './registration.service.js';

@ApiTags('auth')
@Controller('auth')
export class RegistrationController {
  constructor(
    private readonly registration: RegistrationService,
    private readonly sessions: SessionService,
  ) {}

  @Public()
  @Post('register')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Sign up',
    description:
      'Public; needs the CSRF token of a pre-session. Allowed in registration mode `open`, and in `invite` mode with the token of an app invitation. Creates the account, its private household and preferences, uses up the invitation and signs in (sets a new `__Host-fintrack_session`; fetch the new CSRF token afterwards).',
  })
  @ApiNoContentResponse({ description: 'Signed up and signed in.' })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; password field errors PASSWORD_TOO_SHORT, PASSWORD_TOO_LONG, PASSWORD_TOO_COMMON.',
    ),
  })
  @ApiResponse({
    status: 403,
    ...problemResponse(
      'REGISTRATION_CLOSED: mode `closed`, or `invite` without an invitation; INVITATION_EMAIL_MISMATCH: the invitation is bound to another address; CSRF_INVALID.',
    ),
  })
  @ApiResponse({
    status: 404,
    ...problemResponse('INVITATION_INVALID: unknown, expired, used or revoked (all alike).'),
  })
  @ApiResponse({
    status: 409,
    ...problemResponse('EMAIL_TAKEN: the address already has an account.'),
  })
  @ApiResponse({ status: 429, ...problemResponse('RATE_LIMITED, with Retry-After.') })
  async register(
    @Body() dto: RegisterRequestDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const session = await this.registration.register(dto, request);
    setSessionCookie(response, session);
    this.sessions.replaceCurrent(request, session);
  }
}
