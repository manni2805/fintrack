import { Body, Controller, Delete, HttpCode, Post, Req } from '@nestjs/common';
import { ApiNoContentResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { SignedIn, type SignedInSession } from '../auth/session/auth.guard.js';
import { clientAddress } from '../http/client-address.js';
import { problemResponse } from '../openapi/problem-response.js';
import { PushSubscriptionRequestDto } from './dto/push-subscription.dto.js';
import { PushSubscriptions } from './push-subscriptions.service.js';

/** Web Push on the device of the request (S19, ADR 0031). */
@ApiTags('notifications')
@Controller('push/subscription')
export class PushController {
  constructor(private readonly subscriptions: PushSubscriptions) {}

  @Post()
  @HttpCode(204)
  @ApiOperation({
    summary: 'Turn Web Push on for this device',
    description:
      'Belongs to this session and ends with it. It replaces what the session had; an endpoint of another user moves to this one. At most 10 devices, then the oldest is dropped. No other field, so without the `expirationTime` of `PushSubscription.toJSON()`.',
  })
  @ApiNoContentResponse({ description: 'This device gets notifications.' })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED: IS_PUSH_ENDPOINT (no known push service), IS_PUSH_PUBLIC_KEY, IS_PUSH_AUTH_SECRET.',
    ),
  })
  @ApiResponse({ status: 401, ...problemResponse('UNAUTHENTICATED') })
  @ApiResponse({ status: 403, ...problemResponse('CSRF_INVALID') })
  @ApiResponse({ status: 409, ...problemResponse('PUSH_DISABLED: no VAPID keys are set.') })
  @ApiResponse({
    status: 429,
    ...problemResponse('RATE_LIMITED, with Retry-After: 30 per 15 minutes.'),
  })
  register(
    @SignedIn() session: SignedInSession,
    @Req() request: Request,
    @Body() body: PushSubscriptionRequestDto,
  ): Promise<void> {
    return this.subscriptions.register(session, clientAddress(request), body);
  }

  @Delete()
  @HttpCode(204)
  @ApiOperation({
    summary: 'Turn Web Push off for this device',
    description: 'No body: the one of this session. 204 as well when there is none.',
  })
  @ApiNoContentResponse({ description: 'This device gets no more notifications.' })
  @ApiResponse({ status: 401, ...problemResponse('UNAUTHENTICATED') })
  @ApiResponse({ status: 403, ...problemResponse('CSRF_INVALID') })
  remove(@SignedIn() session: SignedInSession): Promise<void> {
    return this.subscriptions.remove(session);
  }
}
