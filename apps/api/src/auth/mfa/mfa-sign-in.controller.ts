import { Body, Controller, Header, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { problemResponse } from '../../openapi/problem-response.js';
import { SignInResponseDto } from '../dto/sign-in-response.dto.js';
import { Public } from '../session/public.decorator.js';
import { SignInCompletionService } from '../sign-in/sign-in-completion.service.js';
import {
  MfaCodeRequestDto,
  MfaEnrolmentResponseDto,
  MfaSignInEnrolledResponseDto,
} from './dto/mfa.dto.js';
import { MfaEnrolmentService } from './mfa-enrolment.service.js';
import { MfaSignInService } from './mfa-sign-in.service.js';

/** What a browser with a pending sign-in may do (ADR 0024); nobody is signed in yet. */
@ApiTags('auth')
@Controller('auth/mfa')
export class MfaSignInController {
  constructor(
    private readonly mfa: MfaSignInService,
    private readonly enrolment: MfaEnrolmentService,
    private readonly signIn: SignInCompletionService,
  ) {}

  @Public()
  @Post('verify')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Complete a sign-in with a second factor',
    description:
      'Public; needs the pending sign-in and its CSRF token (after status `mfaRequired`). Takes a code of the authenticator app or a recovery code and signs in: a new `__Host-fintrack_session` is set, fetch the new CSRF token afterwards. The pending sign-in ends after 10 minutes or 5 codes. After too many wrong codes the account gets 429 for codes of the app, for up to a day; a recovery code still works.',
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

  @Public()
  @Post('enrolment')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Set up the second factor during the sign-in',
    description:
      'Public; needs the pending sign-in and its CSRF token (after status `mfaEnrolmentRequired`). Returns the secret once; starting again replaces it.',
  })
  @ApiOkResponse({ type: MfaEnrolmentResponseDto })
  @ApiResponse({
    status: 401,
    ...problemResponse('MFA_SIGN_IN_EXPIRED: no pending sign-in; sign in again.'),
  })
  @ApiResponse({ status: 403, ...problemResponse('CSRF_INVALID') })
  @ApiResponse({ status: 409, ...problemResponse('MFA_ALREADY_ENABLED: sign in again.') })
  @ApiResponse({ status: 429, ...problemResponse('RATE_LIMITED, with Retry-After.') })
  startEnrolment(@Req() request: Request): Promise<MfaEnrolmentResponseDto> {
    return this.enrolment.startPending(request);
  }

  @Public()
  @Post('enrolment/confirm')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Complete the sign-in with the first code of the new authenticator',
    description:
      'Public; needs the same pending sign-in. Returns the recovery codes once and signs in: a new `__Host-fintrack_session` is set, fetch the new CSRF token afterwards. Ends every other session of the user.',
  })
  @ApiOkResponse({ type: MfaSignInEnrolledResponseDto })
  @ApiResponse({
    status: 400,
    ...problemResponse('VALIDATION_FAILED; field error code MFA_CODE_INVALID.'),
  })
  @ApiResponse({
    status: 401,
    ...problemResponse('MFA_SIGN_IN_EXPIRED: no pending sign-in; sign in again.'),
  })
  @ApiResponse({ status: 403, ...problemResponse('CSRF_INVALID') })
  @ApiResponse({
    status: 409,
    ...problemResponse('MFA_ENROLMENT_EXPIRED: nothing to confirm; start again.'),
  })
  @ApiResponse({ status: 429, ...problemResponse('RATE_LIMITED, with Retry-After.') })
  async confirmEnrolment(
    @Body() dto: MfaCodeRequestDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<MfaSignInEnrolledResponseDto> {
    const { next, recoveryCodes } = await this.enrolment.confirmPending(dto.code, request);
    return { ...this.signIn.deliver(next, request, response), recoveryCodes };
  }
}
