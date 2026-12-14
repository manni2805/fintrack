import { Body, Controller, Get, Header, HttpCode, Post, Req, Res } from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { problemResponse } from '../../openapi/problem-response.js';
import { SignedIn, type SignedInSession } from '../session/auth.guard.js';
import { SessionService, setSessionCookie } from '../session/session.service.js';
import {
  MfaCodeRequestDto,
  MfaEnrolmentRequestDto,
  MfaEnrolmentResponseDto,
  MfaProofRequestDto,
  MfaRecoveryCodesResponseDto,
  MfaStatusResponseDto,
} from './dto/mfa.dto.js';
import { MfaEnrolmentService } from './mfa-enrolment.service.js';
import { MfaManagementService } from './mfa-management.service.js';
import { MfaPolicyService } from './mfa-policy.service.js';
import { SecondFactorService } from './second-factor.service.js';

const unauthenticated = problemResponse('UNAUTHENTICATED');
const csrfInvalid = problemResponse('CSRF_INVALID');
const rateLimited = problemResponse('RATE_LIMITED, with Retry-After.');

const proofInvalid = problemResponse(
  'VALIDATION_FAILED; field error currentPassword CURRENT_PASSWORD_INCORRECT, or code MFA_CODE_INVALID once the password is right.',
);
const notEnabled = problemResponse('MFA_NOT_ENABLED');

/** The second factor of the signed-in user (ADR 0024). Secrets and codes are shown once. */
@ApiTags('me')
@Controller('me/mfa')
export class MeMfaController {
  constructor(
    private readonly factors: SecondFactorService,
    private readonly policy: MfaPolicyService,
    private readonly enrolment: MfaEnrolmentService,
    private readonly management: MfaManagementService,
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

  @Post('recovery-codes')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Make new recovery codes',
    description:
      'Needs the current password and a valid code. The old recovery codes stop working.',
  })
  @ApiOkResponse({ type: MfaRecoveryCodesResponseDto })
  @ApiResponse({ status: 400, ...proofInvalid })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 409, ...notEnabled })
  @ApiResponse({ status: 429, ...rateLimited })
  async regenerateRecoveryCodes(
    @Body() dto: MfaProofRequestDto,
    @SignedIn() session: SignedInSession,
    @Req() request: Request,
  ): Promise<MfaRecoveryCodesResponseDto> {
    const recoveryCodes = await this.management.regenerateRecoveryCodes(dto, session, request);
    return { recoveryCodes };
  }

  @Post('turn-off')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Turn the second factor off',
    description:
      'Needs the current password and a valid code. Removes the authenticator and the recovery codes. Not possible while the policy is `required`.',
  })
  @ApiNoContentResponse({ description: 'Turned off; the password is enough to sign in.' })
  @ApiResponse({ status: 400, ...proofInvalid })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({
    status: 403,
    ...problemResponse('FORBIDDEN: the second factor is required; CSRF_INVALID.'),
  })
  @ApiResponse({ status: 409, ...notEnabled })
  @ApiResponse({ status: 429, ...rateLimited })
  async turnOff(
    @Body() dto: MfaProofRequestDto,
    @SignedIn() session: SignedInSession,
    @Req() request: Request,
  ): Promise<void> {
    await this.management.turnOff(dto, session, request);
  }

  @Post('replacement')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Start replacing the authenticator',
    description:
      'Needs the current password and a valid code. Returns the new secret once; the old authenticator works until the first code of the new one (`…/confirm`, within one hour).',
  })
  @ApiOkResponse({ type: MfaEnrolmentResponseDto })
  @ApiResponse({ status: 400, ...proofInvalid })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 409, ...notEnabled })
  @ApiResponse({ status: 429, ...rateLimited })
  startReplacement(
    @Body() dto: MfaProofRequestDto,
    @SignedIn() session: SignedInSession,
    @Req() request: Request,
  ): Promise<MfaEnrolmentResponseDto> {
    return this.management.startReplacement(dto, session, request);
  }

  @Post('replacement/confirm')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Finish replacing the authenticator with the first code of the new one',
    description:
      'The old authenticator stops working, the recovery codes stay. Ends every other session and replaces this one: fetch the new CSRF token afterwards.',
  })
  @ApiNoContentResponse({ description: 'Replaced; new session cookie set.' })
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
  async confirmReplacement(
    @Body() dto: MfaCodeRequestDto,
    @SignedIn() session: SignedInSession,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const next = await this.management.confirmReplacement(dto.code, session, request);
    setSessionCookie(response, next);
    this.sessions.replaceCurrent(request, next);
  }
}
