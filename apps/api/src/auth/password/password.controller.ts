import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { ApiNoContentResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { problemResponse } from '../../openapi/problem-response.js';
import { PasswordResetRequestDto } from '../dto/password-reset-request.dto.js';
import { Public } from '../session/public.decorator.js';
import { PasswordResetService } from './password-reset.service.js';

/**
 * `POST /api/auth/password/forgot` (reset by mail) needs SMTP and comes with mail; without SMTP the
 * instance admin creates the link with the CLI (ADR 0001).
 */
@ApiTags('auth')
@Controller('auth/password')
export class PasswordController {
  constructor(private readonly resets: PasswordResetService) {}

  @Public()
  @Post('reset')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Set a new password with a reset link',
    description:
      'Public; needs the CSRF token of a pre-session. Uses up the link and ends every session of the user; sign in afterwards.',
  })
  @ApiNoContentResponse({ description: 'Password set; every session of the user ended.' })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; password field errors PASSWORD_TOO_SHORT, PASSWORD_TOO_LONG, PASSWORD_TOO_COMMON.',
    ),
  })
  @ApiResponse({ status: 403, ...problemResponse('CSRF_INVALID') })
  @ApiResponse({
    status: 404,
    ...problemResponse('RESET_TOKEN_INVALID: unknown, expired, used or replaced (all alike).'),
  })
  @ApiResponse({ status: 429, ...problemResponse('RATE_LIMITED, with Retry-After.') })
  async reset(@Body() dto: PasswordResetRequestDto, @Req() request: Request): Promise<void> {
    await this.resets.reset(dto, request);
  }
}
