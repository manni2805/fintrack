import { Controller, HttpCode, Post, Req } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { SignedIn, type SignedInSession } from '../auth/session/auth.guard.js';
import { clientAddress } from '../http/client-address.js';
import { problemResponse } from '../openapi/problem-response.js';
import { PushTestResponseDto } from './dto/push-test.dto.js';
import { PushTestService } from './push-test.service.js';

/** A Web Push to the own devices (S19, ADR 0031). */
@ApiTags('notifications')
@Controller('notifications/test')
export class PushTestController {
  constructor(private readonly test: PushTestService) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Send a test notification to the own devices',
    description:
      'No body: a fixed text in the language of the user, to every device with Web Push. The answer waits for the push services. `devices: 0`: there is none and nothing was sent. The app does not list it.',
  })
  @ApiOkResponse({ type: PushTestResponseDto })
  @ApiResponse({ status: 401, ...problemResponse('UNAUTHENTICATED') })
  @ApiResponse({ status: 403, ...problemResponse('CSRF_INVALID') })
  @ApiResponse({ status: 409, ...problemResponse('PUSH_DISABLED: no VAPID keys are set.') })
  @ApiResponse({
    status: 429,
    ...problemResponse('RATE_LIMITED, with Retry-After: 5 per 15 minutes.'),
  })
  send(
    @SignedIn() session: SignedInSession,
    @Req() request: Request,
  ): Promise<PushTestResponseDto> {
    return this.test.send(session, clientAddress(request), request.headers['accept-language']);
  }
}
