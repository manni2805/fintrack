import { ErrorCode, MAIL_DISABLED } from '@fintrack/shared';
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
import { ApiException } from '../http/api-exception.js';
import { clientAddress } from '../http/client-address.js';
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
import { HouseholdInvitationsService } from './household-invitations.service.js';
import { forbiddenResponse, notFoundResponse, unauthenticated } from './responses.js';

const rateLimited = problemResponse('RATE_LIMITED, with Retry-After.');
const invitationNotFound = problemResponse(
  'NOT_FOUND: no such household for the user, or the invitation belongs to another household.',
);
const invitationClosed = problemResponse(
  'INVITATION_INVALID: the invitation was accepted (or, for renew, revoked) and cannot change.',
);

/** Invitations into a shared household by link (B20, B21); admins only. */
@ApiTags('households')
@ApiParam({ name: 'hid', format: 'uuid' })
@Controller('households/:hid/invitations')
export class HouseholdInvitationsController {
  constructor(
    private readonly invitations: HouseholdInvitationsService,
    private readonly limiter: RateLimiter,
  ) {}

  @Get()
  @HouseholdAction('invitations.manage')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Invitations with their derived status, newest first (admins)',
    description: 'Never contains a token or link: only the hash is stored.',
  })
  @ApiOkResponse({ type: HouseholdInvitationPageDto })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED: page or pageSize.') })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notFoundResponse })
  list(
    @CurrentHousehold() household: HouseholdContext,
    @Query() query: InvitationListQueryDto,
  ): Promise<HouseholdInvitationPageDto> {
    return this.invitations.list(household.householdId, query.page ?? 1, query.pageSize ?? 10);
  }

  @Post()
  @HouseholdAction('invitations.manage')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Invite a person by link (admins; never into the private household)',
    description:
      'Single use, valid 7 days, not bound to an address. The link is returned only in this response. Invitations by e-mail need mail, which is not available yet: a request with `email` answers 400 with the field error `email: MAIL_DISABLED`. Rate-limited per account together with renew.',
  })
  @ApiCreatedResponse({ type: CreatedHouseholdInvitationDto })
  @ApiResponse({
    status: 400,
    ...problemResponse('VALIDATION_FAILED; field error `email: MAIL_DISABLED`.'),
  })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...notFoundResponse })
  @ApiResponse({ status: 429, ...rateLimited })
  async create(
    @CurrentHousehold() household: HouseholdContext,
    @Body() dto: HouseholdInvitationCreateRequestDto,
    @Req() request: Request,
  ): Promise<CreatedHouseholdInvitationDto> {
    if (dto.email !== undefined) {
      throw new ApiException(
        400,
        ErrorCode.VALIDATION_FAILED,
        {},
        { email: { code: MAIL_DISABLED, params: {} } },
      );
    }
    await this.consume(household, request);
    const issued = await this.invitations.create(household.householdId, household.userId, {
      canEdit: dto.canEdit,
    });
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
      'The old link stops working at once; the new one is returned only in this response. For pending and expired invitations.',
  })
  @ApiOkResponse({ type: CreatedHouseholdInvitationDto })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED: the id is not a UUID.') })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...forbiddenResponse })
  @ApiResponse({ status: 404, ...invitationNotFound })
  @ApiResponse({ status: 409, ...invitationClosed })
  @ApiResponse({ status: 429, ...rateLimited })
  async renew(
    @CurrentHousehold() household: HouseholdContext,
    @Param() params: InvitationParamsDto,
    @Req() request: Request,
  ): Promise<CreatedHouseholdInvitationDto> {
    await this.consume(household, request);
    const issued = await this.invitations.renew(household.householdId, params.id, household.userId);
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
  private consume(household: HouseholdContext, request: Request): Promise<void> {
    return this.limiter.consume(
      [{ limit: RATE_LIMITS.householdInvitationAccount, subject: household.userId }],
      clientAddress(request),
    );
  }
}
