import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { SignedIn, type SignedInSession } from '../../auth/session/auth.guard.js';
import { clientAddress } from '../../http/client-address.js';
import { problemResponse } from '../../openapi/problem-response.js';
import { AdminOnly } from '../admin-only.decorator.js';
import {
  AdminInvitationCreateRequestDto,
  AdminInvitationDto,
  CreatedAdminInvitationDto,
} from './admin-invitation.dto.js';
import { AdminInvitationsService } from './admin-invitations.service.js';

const unauthenticated = problemResponse('UNAUTHENTICATED');
const changeForbidden = problemResponse(
  'CSRF_INVALID. FORBIDDEN: not the administrator of this instance (any more).',
);

/** Invitations with which a person can create an account (S33, B35, B36, ADR 0010). */
@ApiTags('admin')
@AdminOnly()
@Controller('admin/invitations')
export class AdminInvitationsController {
  constructor(private readonly invitations: AdminInvitationsService) {}

  @Get()
  @ApiOperation({
    summary: 'The open invitations to this instance, newest first',
    description:
      'Those of the CLI too, in every registration mode. Without used, withdrawn and expired ones, and never with a link.',
  })
  @ApiOkResponse({ type: AdminInvitationDto, isArray: true })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({
    status: 403,
    ...problemResponse('FORBIDDEN: not the administrator of this instance.'),
  })
  list(): Promise<AdminInvitationDto[]> {
    return this.invitations.list();
  }

  @Post()
  @ApiOperation({
    summary: 'Create an invitation to this instance',
    description:
      'A link for one account, valid for 7 days, to pass on oneself. Works in every registration mode; while it is `closed`, nobody can use the link.',
  })
  @ApiCreatedResponse({ type: CreatedAdminInvitationDto })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED') })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...changeForbidden })
  @ApiResponse({ status: 429, ...problemResponse('RATE_LIMITED, with Retry-After.') })
  create(
    @Body() invitation: AdminInvitationCreateRequestDto,
    @SignedIn() admin: SignedInSession,
    @Req() request: Request,
  ): Promise<CreatedAdminInvitationDto> {
    return this.invitations.create(invitation, admin, clientAddress(request));
  }
}
