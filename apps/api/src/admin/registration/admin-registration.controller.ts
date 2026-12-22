import { Body, Controller, Get, Patch, Req } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { SignedIn, type SignedInSession } from '../../auth/session/auth.guard.js';
import { clientAddress } from '../../http/client-address.js';
import { problemResponse } from '../../openapi/problem-response.js';
import { AdminOnly } from '../admin-only.decorator.js';
import {
  AdminRegistrationDto,
  AdminRegistrationUpdateRequestDto,
} from './admin-registration.dto.js';
import { AdminRegistrationService } from './admin-registration.service.js';

const unauthenticated = problemResponse('UNAUTHENTICATED');

/** Who can create an account on this instance (S33, ADR 0010). */
@ApiTags('admin')
@AdminOnly()
@Controller('admin/registration')
export class AdminRegistrationController {
  constructor(private readonly registration: AdminRegistrationService) {}

  @Get()
  @ApiOperation({ summary: 'Who can create an account' })
  @ApiOkResponse({ type: AdminRegistrationDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({
    status: 403,
    ...problemResponse('FORBIDDEN: not the administrator of this instance.'),
  })
  get(): Promise<AdminRegistrationDto> {
    return this.registration.get();
  }

  @Patch()
  @ApiOperation({
    summary: 'Change who can create an account',
    description:
      'Works at once, also for a sign-up that has begun. No invitation ends: those that are still valid work again when `closed` is lifted. The same values change nothing.',
  })
  @ApiOkResponse({ type: AdminRegistrationDto })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED, also without any field.') })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({
    status: 403,
    ...problemResponse(
      'CSRF_INVALID. FORBIDDEN: not the administrator of this instance (any more).',
    ),
  })
  update(
    @Body() changes: AdminRegistrationUpdateRequestDto,
    @SignedIn() admin: SignedInSession,
    @Req() request: Request,
  ): Promise<AdminRegistrationDto> {
    return this.registration.update(changes, admin, clientAddress(request));
  }
}
