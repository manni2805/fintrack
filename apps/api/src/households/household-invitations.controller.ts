import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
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
import { RateLimiter } from '../auth/rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../auth/rate-limit/rate-limits.js';
import { clientAddress } from '../http/client-address.js';
import {
  InstanceSettingsService,
  householdInviteAllowsSignup,
} from '../instance/instance-settings.service.js';
import { MailService } from '../mail/mail.service.js';
import { problemResponse } from '../openapi/problem-response.js';
import {
  CurrentHousehold,
  HouseholdAction,
  type HouseholdContext,
} from './access/household-access.js';
import {
  CreatedHouseholdInvitationDto,
  HouseholdInvitationCreateRequestDto,
  HouseholdInvitationPageDto,
  InvitationListQueryDto,
  InvitationParamsDto,
} from './dto/invitation.dto.js';
import {
  HouseholdInvitationsService,
  type InvitationRequestContext,
  mailDisabled,
} from './household-invitations.service.js';
import { forbiddenResponse, notFoundResponse, unauthenticated } from './responses.js';

const rateLimited = problemResponse('RATE_LIMITED, with Retry-After.');
const invitationNotFound = problemResponse(
  'NOT_FOUND: no such household for the user, or the invitation belongs to another household.',
);
const invitationClosed = problemResponse(
  'INVITATION_INVALID: the invitation was accepted (or, for renew, revoked) and cannot change.',
);
const mailFailed = problemResponse(
  'MAIL_DELIVERY_FAILED: the invitation mail could not be sent; nothing was created or changed.',
);

/** What the invitation mail needs from the request. */
const requestContext = (request: Request): InvitationRequestContext => ({
  ip: clientAddress(request),
  acceptLanguage: request.headers['accept-language'],
});

/** Invitations into a shared household by link or e-mail (B20, B21); admins only. */
@ApiTags('households')
@ApiParam({ name: 'hid', format: 'uuid' })
@Controller('households/:hid/invitations')
export class HouseholdInvitationsController {
  constructor(
    private readonly invitations: HouseholdInvitationsService,
    private readonly limiter: RateLimiter,
    private readonly mail: MailService,
    private readonly settings: InstanceSettingsService,
  ) {}

  @Get()
  @HouseholdAction('invitations.manage')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Invitations with their derived status, newest first (admins)',
    description:
      'Never contains a token or link: only the hash is stored. `signupAllowed` says whether somebody without an account may create one with a household invitation.',
  })
  @ApiOkResponse({ type: HouseholdInvitationPageDto })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED: page or pageSize.') })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notFoundResponse })
  async list(
    @CurrentHousehold() household: HouseholdContext,
    @Query() query: InvitationListQueryDto,
  ): Promise<HouseholdInvitationPageDto> {
    const [page, settings] = await Promise.all([
      this.invitations.list(household.householdId, query.page ?? 1, query.pageSize ?? 10),
      this.settings.get(),
    ]);
    return { ...page, signupAllowed: householdInviteAllowsSignup(settings) };
  }

  @Post()
  @HouseholdAction('invitations.manage')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Invite a person by link or e-mail (admins; never into the private household)',
    description:
      "Single use, valid 7 days. Without `email`: a link invitation, not bound to an address; the link is returned only in this response. With `email` (only with SMTP, else 400 with the field error `email: MAIL_DISABLED`): bound to that address and mailed to it in the inviter's language; `link` is `null`. Rate-limited per account together with renew, and invitation mails per recipient address.",
  })
  @ApiCreatedResponse({ type: CreatedHouseholdInvitationDto })
  @ApiResponse({
    status: 400,
    ...problemResponse('VALIDATION_FAILED; field error `email: MAIL_DISABLED` without SMTP.'),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notFoundResponse })
  @ApiResponse({ status: 429, ...rateLimited })
  @ApiResponse({ status: 503, ...mailFailed })
  async create(
    @CurrentHousehold() household: HouseholdContext,
    @Body() dto: HouseholdInvitationCreateRequestDto,
    @Req() request: Request,
  ): Promise<CreatedHouseholdInvitationDto> {
    if (dto.email !== undefined && !this.mail.enabled) throw mailDisabled();
    await this.consume(household, request);
    const issued = await this.invitations.create(
      household.householdId,
      household.userId,
      { canEdit: dto.canEdit, ...(dto.email === undefined ? {} : { email: dto.email }) },
      requestContext(request),
    );
    return issued.invitation;
  }

  @Post(':id/renew')
  @HttpCode(200)
  @HouseholdAction('invitations.manage')
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({
    summary: 'Renew an invitation: a new link and 7 more days (admins)',
    description:
      'The old link stops working at once. A link invitation returns the new link only in this response; an e-mail invitation stays bound and is mailed again (`link` is `null`; without SMTP 400 with the field error `email: MAIL_DISABLED`). For pending and expired invitations.',
  })
  @ApiOkResponse({ type: CreatedHouseholdInvitationDto })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED: the id is not a UUID, or field error `email: MAIL_DISABLED` for an e-mail invitation without SMTP.',
    ),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...invitationNotFound })
  @ApiResponse({ status: 409, ...invitationClosed })
  @ApiResponse({ status: 429, ...rateLimited })
  @ApiResponse({ status: 503, ...mailFailed })
  async renew(
    @CurrentHousehold() household: HouseholdContext,
    @Param() params: InvitationParamsDto,
    @Req() request: Request,
  ): Promise<CreatedHouseholdInvitationDto> {
    await this.consume(household, request);
    const issued = await this.invitations.renew(
      household.householdId,
      params.id,
      household.userId,
      requestContext(request),
    );
    return issued.invitation;
  }

  @Delete(':id')
  @HttpCode(204)
  @HouseholdAction('invitations.manage')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({
    summary: 'Revoke an invitation (admins)',
    description: 'The link stops working at once; revoking again changes nothing.',
  })
  @ApiNoContentResponse({ description: 'Revoked.' })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED: the id is not a UUID.') })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...invitationNotFound })
  @ApiResponse({ status: 409, ...invitationClosed })
  async revoke(
    @CurrentHousehold() household: HouseholdContext,
    @Param() params: InvitationParamsDto,
  ): Promise<void> {
    await this.invitations.revoke(household.householdId, params.id, household.userId);
  }

  /** Creating and renewing share one limit per account (ADR 0020). */
  private async consume(household: HouseholdContext, request: Request): Promise<void> {
    await this.limiter.consume(
      [{ limit: RATE_LIMITS.householdInvitationAccount, subject: household.userId }],
      clientAddress(request),
    );
  }
}
