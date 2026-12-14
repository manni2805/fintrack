import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { problemResponse } from '../../openapi/problem-response.js';
import { SignInResponseDto } from '../dto/sign-in-response.dto.js';
import { Public } from '../session/public.decorator.js';
import { SignInCompletionService } from '../sign-in/sign-in-completion.service.js';
import { MfaCodeRequestDto } from './dto/mfa.dto.js';
import { MfaSignInService } from './mfa-sign-in.service.js';

/** What a browser with a pending sign-in may do (ADR 0024); nobody is signed in yet. */
@ApiTags('auth')
@Controller('auth/mfa')
export class MfaSignInController {
  constructor(
    private readonly mfa: MfaSignInService,
    private readonly signIn: SignInCompletionService,
  ) {}

  @Public()
  @Post('verify')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Complete a sign-in with a second factor',
    description:
      'Public; needs the pending sign-in and its CSRF token (after status `mfaRequired`). Takes a code of the authenticator app or a recovery code and signs in: a new `__Host-fintrack_session` is set, fetch the new CSRF token afterwards. The pending sign-in ends after 10 minutes or 5 codes.',
  })
  @ApiOkResponse({ type: SignInResponseDto })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field error code MFA_CODE_INVALID for a wrong, used or expired code alike.',
    ),
  })
  @ApiResponse({
    status: 401,
    ...problemResponse('MFA_SIGN_IN_EXPIRED: no pending sign-in; sign in again.'),
  })
  @ApiResponse({ status: 403, ...problemResponse('CSRF_INVALID') })
  @ApiResponse({ status: 429, ...problemResponse('RATE_LIMITED, with Retry-After.') })
  async verify(
    @Body() dto: MfaCodeRequestDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SignInResponseDto> {
    return this.signIn.deliver(await this.mfa.verify(dto.code, request), request, response);
  }
}
