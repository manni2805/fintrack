import { Controller, Get, Header, Req, Res } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { problemResponse } from '../openapi/problem-response.js';
import { CsrfResponseDto } from './dto/csrf-response.dto.js';
import { Public } from './session/public.decorator.js';
import { SessionService, setSessionCookie } from './session/session.service.js';
import { deriveCsrfToken } from './session/tokens.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly sessions: SessionService) {}

  /**
   * The CSRF token of the current session (ADR 0012). Without a valid session it creates an
   * anonymous pre-session (2 hours) and sets its cookie: the one deliberate GET with a side effect.
   */
  @Public()
  @Get('csrf')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'CSRF token of the current session',
    description:
      'Public. Creates an anonymous pre-session and sets `__Host-fintrack_session` when the request has no valid session; changes no user data.',
  })
  @ApiOkResponse({ type: CsrfResponseDto })
  @ApiResponse({ status: 429, ...problemResponse('RATE_LIMITED: too many new pre-sessions.') })
  async csrf(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<CsrfResponseDto> {
    let session = await this.sessions.current(request);
    if (session === null) {
      const started = await this.sessions.start(null);
      setSessionCookie(response, started);
      this.sessions.replaceCurrent(request, started);
      session = started;
    }
    return { csrfToken: deriveCsrfToken(session.token) };
  }
}
