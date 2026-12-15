import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiNoContentResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { SignedIn, type SignedInSession } from '../auth/session/auth.guard.js';
import { clearSessionCookie } from '../auth/session/session.service.js';
import { problemResponse } from '../openapi/problem-response.js';
import { AccountDeletionService } from './account-deletion.service.js';
import { AccountDeletionRequestDto } from './dto/account-deletion-request.dto.js';

/** A POST and not a DELETE, because a body has no defined meaning there and it needs the password. */
@ApiTags('auth')
@Controller('auth/account')
export class AccountDeletionController {
  constructor(private readonly deletion: AccountDeletionService) {}

  @Post('deletion')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Delete the own account',
    description:
      'Cannot be undone. Needs the current password and, with a second factor, a valid code. Deletes the private household with everything in it and ends the memberships in shared households: their records stay without a name, the longest-standing member becomes admin if the only one goes, and the household goes with its last member. Clears the cookie, `Clear-Site-Data: "cache"`.',
  })
  @ApiNoContentResponse({ description: 'Account deleted, signed out.' })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; field error currentPassword CURRENT_PASSWORD_INCORRECT, or code MFA_CODE_INVALID once the password is right; code IS_STRING if it is missing but needed.',
    ),
  })
  @ApiResponse({ status: 401, ...problemResponse('UNAUTHENTICATED') })
  @ApiResponse({ status: 403, ...problemResponse('CSRF_INVALID') })
  @ApiResponse({
    status: 409,
    ...problemResponse('LAST_INSTANCE_ADMIN: the only instance admin cannot delete the account.'),
  })
  @ApiResponse({ status: 429, ...problemResponse('RATE_LIMITED, with Retry-After.') })
  async delete(
    @Body() dto: AccountDeletionRequestDto,
    @SignedIn() session: SignedInSession,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.deletion.delete(dto, session, request);
    clearSessionCookie(response);
    response.setHeader('Clear-Site-Data', '"cache"');
  }
}
