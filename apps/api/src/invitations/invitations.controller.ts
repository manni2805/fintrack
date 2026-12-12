import { ErrorCode } from '@fintrack/shared';
import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SignedIn, type SignedInSession } from '../auth/session/auth.guard.js';
import type { Request } from 'express';
import { RateLimiter, perAddress } from '../auth/rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../auth/rate-limit/rate-limits.js';
import { Public } from '../auth/session/public.decorator.js';
import { ApiException } from '../http/api-exception.js';
import { clientAddress } from '../http/client-address.js';
import { InstanceSettingsService } from '../instance/instance-settings.service.js';
import { HouseholdSummaryDto } from '../households/dto/household.dto.js';
import { HouseholdInvitationsService } from '../households/household-invitations.service.js';
import { problemResponse } from '../openapi/problem-response.js';
import { AppInvitationService } from './app-invitation.service.js';
import {
  InvitationAcceptRequestDto,
  InvitationPreviewRequestDto,
  InvitationPreviewResponseDto,
} from './dto/invitation-preview.dto.js';

@ApiTags('invitations')
@Controller('invitations')
export class InvitationsController {
  constructor(
    private readonly invitations: AppInvitationService,
    private readonly householdInvitations: HouseholdInvitationsService,
    private readonly settings: InstanceSettingsService,
    private readonly limiter: RateLimiter,
  ) {}

  /**
   * What an invitation link offers (A05), before anyone signs in. The token travels in the body,
   * never in a URL. A household invitation also shows the household's name, the inviter and the
   * permission – never the invited address.
   */
  @Public()
  @Post('preview')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Preview an invitation',
    description:
      'Public; needs the CSRF token of a (pre-)session. Never returns the invited e-mail address.',
  })
  @ApiOkResponse({ type: InvitationPreviewResponseDto })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED: not a token.') })
  @ApiResponse({ status: 403, ...problemResponse('CSRF_INVALID') })
  @ApiResponse({
    status: 404,
    ...problemResponse('INVITATION_INVALID: unknown, expired, used or revoked (all alike).'),
  })
  @ApiResponse({ status: 429, ...problemResponse('RATE_LIMITED, with Retry-After.') })
  async preview(
    @Body() dto: InvitationPreviewRequestDto,
    @Req() request: Request,
  ): Promise<InvitationPreviewResponseDto> {
    const ip = clientAddress(request);
    await this.limiter.consume([perAddress(RATE_LIMITS.invitationPreviewIp, ip)], ip);
    const { registrationMode, householdInviteSignup } = await this.settings.get();
    const setupRequired = await this.settings.setupRequired();
    const invitation = await this.invitations.findUsable(dto.token);
    if (invitation !== null) {
      return {
        kind: 'app',
        expiresAt: invitation.expiresAt.toISOString(),
        boundToEmail: invitation.boundToEmail,
        // App invitations are for `invite` mode; `open` lets anyone sign up anyway, `closed`
        // nobody; before the setup nobody but the instance admin (A00).
        signupAllowed: registrationMode !== 'closed' && !setupRequired,
        household: null,
      };
    }
    const household = await this.householdInvitations.findUsable(dto.token);
    if (household === null) throw new ApiException(404, ErrorCode.INVITATION_INVALID);
    return {
      kind: 'household',
      expiresAt: household.expiresAt.toISOString(),
      boundToEmail: household.boundToEmail,
      // "Who may accept a household invitation without an account" (ADR 0010).
      signupAllowed: !setupRequired && (registrationMode === 'open' || householdInviteSignup),
      household: {
        name: household.householdName,
        inviterName: household.inviterName,
        canEdit: household.canEdit,
      },
    };
  }

  /** A signed-in user joins a shared household with an invitation link (A05). */
  @Post('accept')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Accept a household invitation',
    description:
      'Joins as a member with the invited permission; the household becomes the active one. Single use. Rate-limited per account; every attempt counts.',
  })
  @ApiOkResponse({ type: HouseholdSummaryDto })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED: not a token.') })
  @ApiResponse({ status: 401, ...problemResponse('UNAUTHENTICATED') })
  @ApiResponse({
    status: 403,
    ...problemResponse(
      'INVITATION_EMAIL_MISMATCH: bound to another address; CSRF_INVALID without a CSRF token.',
    ),
  })
  @ApiResponse({
    status: 404,
    ...problemResponse(
      'INVITATION_INVALID: unknown, expired, used or revoked (all alike), or an app invitation.',
    ),
  })
  @ApiResponse({
    status: 409,
    ...problemResponse('ALREADY_MEMBER: the invitation stays usable for someone else.'),
  })
  @ApiResponse({ status: 429, ...problemResponse('RATE_LIMITED, with Retry-After.') })
  async accept(
    @SignedIn() session: SignedInSession,
    @Body() dto: InvitationAcceptRequestDto,
    @Req() request: Request,
  ): Promise<HouseholdSummaryDto> {
    await this.limiter.consume(
      [{ limit: RATE_LIMITS.invitationAcceptAccount, subject: session.userId }],
      clientAddress(request),
    );
    return this.householdInvitations.accept(session.userId, dto.token);
  }
}
