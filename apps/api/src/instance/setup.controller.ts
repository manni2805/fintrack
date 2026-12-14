import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { SignInResponseDto } from '../auth/dto/sign-in-response.dto.js';
import { Public } from '../auth/session/public.decorator.js';
import { SignInCompletionService } from '../auth/sign-in/sign-in-completion.service.js';
import { problemResponse } from '../openapi/problem-response.js';
import { SetupRequestDto } from './dto/setup-request.dto.js';
import { SetupService } from './setup.service.js';

@ApiTags('setup')
@Controller('setup')
export class SetupController {
  constructor(
    private readonly setup: SetupService,
    private readonly signIn: SignInCompletionService,
  ) {}

  @Public()
  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Create the instance admin',
    description:
      'Public; needs the CSRF token of a pre-session. Only while no user exists. Creates the admin, its private household and preferences, and signs it in (sets `__Host-fintrack_session`).',
  })
  @ApiOkResponse({ type: SignInResponseDto })
  @ApiResponse({
    status: 400,
    ...problemResponse(
      'VALIDATION_FAILED; password field errors PASSWORD_TOO_SHORT, PASSWORD_TOO_LONG, PASSWORD_TOO_COMMON.',
    ),
  })
  @ApiResponse({ status: 403, ...problemResponse('CSRF_INVALID') })
  @ApiResponse({ status: 409, ...problemResponse('SETUP_ALREADY_COMPLETED: a user exists.') })
  @ApiResponse({ status: 429, ...problemResponse('RATE_LIMITED, with Retry-After.') })
  async setUpInstance(
    @Body() dto: SetupRequestDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SignInResponseDto> {
    return this.signIn.deliver(await this.setup.setUp(dto, request), request, response);
  }
}
