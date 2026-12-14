import { Body, Controller, Get, Header, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { problemResponse } from '../../openapi/problem-response.js';
import { SignedIn, type SignedInSession } from '../session/auth.guard.js';
import { SessionService, setSessionCookie } from '../session/session.service.js';
import {
  MfaCodeRequestDto,
  MfaEnrolmentRequestDto,
  MfaEnrolmentResponseDto,
  MfaRecoveryCodesResponseDto,
  MfaStatusResponseDto,
} from './dto/mfa.dto.js';
import { MfaEnrolmentService } from './mfa-enrolment.service.js';
import { MfaPolicyService } from './mfa-policy.service.js';
import { SecondFactorService } from './second-factor.service.js';

const unauthenticated = problemResponse('UNAUTHENTICATED');
const csrfInvalid = problemResponse('CSRF_INVALID');
const rateLimited = problemResponse('RATE_LIMITED, with Retry-After.');

/** The second factor of the signed-in user (ADR 0024). Secrets and codes are shown once. */
@ApiTags('me')
@Controller('me/mfa')
export class MeMfaController {
  constructor(
    private readonly factors: SecondFactorService,
    private readonly policy: MfaPolicyService,
    private readonly enrolment: MfaEnrolmentService,
    private readonly sessions: SessionService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'The own second factor' })
  @ApiOkResponse({ type: MfaStatusResponseDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  async status(@SignedIn() session: SignedInSession): Promise<MfaStatusResponseDto> {
    const status = await this.factors.status(session.userId);
    return {
      enabled: status !== null,
      enabledAt: status?.enabledAt.toISOString() ?? null,
      recoveryCodesLeft: status?.recoveryCodesLeft ?? 0,
      policy: this.policy.local,
    };
  }

  @Post('enrolment')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Start setting up the second factor',
    description:
      'Needs the current password. Returns the secret once; it counts only after the first code (`…/confirm`, within one hour). Starting again replaces it.',
  })
  @ApiOkResponse({ type: MfaEnrolmentResponseDto })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field error currentPassword CURRENT_PASSWORD_INCORRECT.',
    ),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 409, ...problemResponse('MFA_ALREADY_ENABLED') })
  @ApiResponse({ status: 429, ...rateLimited })
  start(
    @Body() dto: MfaEnrolmentRequestDto,
    @SignedIn() session: SignedInSession,
    @Req() request: Request,
  ): Promise<MfaEnrolmentResponseDto> {
    return this.enrolment.start(dto.currentPassword, session, request);
  }

  @Post('enrolment/confirm')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Finish setting up the second factor with the first code',
    description:
      'Takes a code of the authenticator app. Returns the recovery codes once, ends every other session and replaces this one: fetch the new CSRF token afterwards.',
  })
  @ApiOkResponse({ type: MfaRecoveryCodesResponseDto })
  @ApiResponse({
    status: 400,
    ...problemResponse('VALIDATION_FAILED; field error code MFA_CODE_INVALID.'),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({
    status: 409,
    ...problemResponse('MFA_ENROLMENT_EXPIRED: nothing to confirm; start again.'),
  })
  @ApiResponse({ status: 429, ...rateLimited })
  async confirm(
    @Body() dto: MfaCodeRequestDto,
    @SignedIn() session: SignedInSession,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<MfaRecoveryCodesResponseDto> {
    const { next, recoveryCodes } = await this.enrolment.confirm(dto.code, session, request);
    setSessionCookie(response, next);
    this.sessions.replaceCurrent(request, next);
    return { recoveryCodes };
  }
}
