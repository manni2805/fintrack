import { ErrorCode } from '@fintrack/shared';
import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { RateLimiter, perAddress } from '../auth/rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../auth/rate-limit/rate-limits.js';
import { Public } from '../auth/session/public.decorator.js';
import { ApiException } from '../http/api-exception.js';
import { clientAddress } from '../http/client-address.js';
import { InstanceSettingsService } from '../instance/instance-settings.service.js';
import { problemResponse } from '../openapi/problem-response.js';
import { AppInvitationService } from './app-invitation.service.js';
import {
  InvitationPreviewRequestDto,
  InvitationPreviewResponseDto,
} from './dto/invitation-preview.dto.js';

@ApiTags('invitations')
@Controller('invitations')
export class InvitationsController {
  constructor(
    private readonly invitations: AppInvitationService,
    private readonly settings: InstanceSettingsService,
    private readonly limiter: RateLimiter,
  ) {}

  /**
   * What an invitation link offers (A05), before anyone signs in. The token travels in the body,
   * never in a URL. Household invitations (household name, inviter, permission) are added by the
   * households slice; until then every valid token is an app invitation.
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
    const invitation = await this.invitations.findUsable(dto.token);
    if (invitation === null) throw new ApiException(404, ErrorCode.INVITATION_INVALID);
    const { registrationMode } = await this.settings.get();
    return {
      kind: 'app',
      expiresAt: invitation.expiresAt.toISOString(),
      boundToEmail: invitation.boundToEmail,
      // App invitations are for `invite` mode; `open` lets anyone sign up anyway, `closed` nobody;
      // before the setup nobody but the instance admin (A00).
      signupAllowed: registrationMode !== 'closed' && !(await this.settings.setupRequired()),
    };
  }
}
