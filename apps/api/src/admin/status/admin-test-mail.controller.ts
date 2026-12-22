import { Controller, HttpCode, Post, Req } from '@nestjs/common';
import { ApiNoContentResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { SignedIn, type SignedInSession } from '../../auth/session/auth.guard.js';
import { clientAddress } from '../../http/client-address.js';
import { problemResponse } from '../../openapi/problem-response.js';
import { AdminOnly } from '../admin-only.decorator.js';
import { AdminTestMailService } from './admin-test-mail.service.js';

/** A mail with which the administrator tries the mail server (S34, ADR 0030). */
@ApiTags('admin')
@AdminOnly()
@Controller('admin/test-mail')
export class AdminTestMailController {
  constructor(private readonly testMail: AdminTestMailService) {}

  @Post()
  @HttpCode(204)
  @ApiOperation({
    summary: 'Send a test mail to the own address',
    description:
      'No body: the mail goes to the stored address of the administrator, with a fixed text in their language. The answer waits for the mail server.',
  })
  @ApiNoContentResponse({ description: 'The mail server accepted the mail.' })
  @ApiResponse({ status: 401, ...problemResponse('UNAUTHENTICATED') })
  @ApiResponse({
    status: 403,
    ...problemResponse(
      'CSRF_INVALID. FORBIDDEN: not the administrator of this instance (any more).',
    ),
  })
  @ApiResponse({ status: 409, ...problemResponse('MAIL_DISABLED: no mail server is set.') })
  @ApiResponse({
    status: 429,
    ...problemResponse('RATE_LIMITED, with Retry-After: 5 per hour, failed ones too.'),
  })
  @ApiResponse({
    status: 503,
    ...problemResponse(
      'MAIL_DELIVERY_FAILED: the mail server did not take it. The log of the API has the cause.',
    ),
  })
  send(@SignedIn() admin: SignedInSession, @Req() request: Request): Promise<void> {
    return this.testMail.send(admin, clientAddress(request), request.headers['accept-language']);
  }
}
