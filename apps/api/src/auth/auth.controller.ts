import { Body, Controller, Get, Header, HttpCode, Post, Req, Res } from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { clientAddress } from '../http/client-address.js';
import { problemResponse } from '../openapi/problem-response.js';
import { AuthService } from './auth.service.js';
import { CsrfResponseDto } from './dto/csrf-response.dto.js';
import { LoginRequestDto } from './dto/login-request.dto.js';
import { MeResponseDto } from './dto/me-response.dto.js';
import { RateLimiter } from './rate-limit/rate-limiter.js';
import { RATE_LIMITS } from './rate-limit/rate-limits.js';
import { SignedIn, type SignedInSession } from './session/auth.guard.js';
import { Public } from './session/public.decorator.js';
import { SessionService, clearSessionCookie, setSessionCookie } from './session/session.service.js';
import { deriveCsrfToken } from './session/tokens.js';

const unauthenticated = problemResponse('UNAUTHENTICATED: no signed-in session.');
const csrfInvalid = problemResponse('CSRF_INVALID: wrong origin or missing CSRF token.');

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly limiter: RateLimiter,
  ) {}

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
  @ApiResponse({
    status: 429,
    ...problemResponse(
      'RATE_LIMITED: too many new pre-sessions from this address, with Retry-After.',
    ),
  })
  async getCsrfToken(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<CsrfResponseDto> {
    let session = await this.sessions.current(request);
    if (session === null) {
      const ip = clientAddress(request);
      await this.limiter.consume([{ limit: RATE_LIMITS.preSessionIp, subject: ip }], ip);
      const started = await this.sessions.start(null);
      setSessionCookie(response, started);
      this.sessions.replaceCurrent(request, started);
      session = started;
    }
    return { csrfToken: deriveCsrfToken(session.token) };
  }

  /** Sign-in with e-mail and password; a new session replaces the current one (rotation). */
  @Public()
  @Post('login')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Sign in',
    description:
      'Public; needs the CSRF token of the current (pre-)session. Sets a new `__Host-fintrack_session`; afterwards fetch the new CSRF token.',
  })
  @ApiNoContentResponse({ description: 'Signed in.' })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED') })
  @ApiResponse({
    status: 401,
    ...problemResponse('INVALID_CREDENTIALS: the same answer for any wrong e-mail or password.'),
  })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 429, ...problemResponse('RATE_LIMITED, with Retry-After.') })
  async login(
    @Body() dto: LoginRequestDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const session = await this.auth.login(dto, request);
    setSessionCookie(response, session);
    this.sessions.replaceCurrent(request, session);
  }

  /** Sign-out: the session row is deleted, the cookie and the browser's HTTP cache are cleared. */
  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ summary: 'Sign out' })
  @ApiNoContentResponse({ description: 'Signed out; `Clear-Site-Data: "cache"`.' })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  async logout(
    @SignedIn() session: SignedInSession,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(session, request);
    clearSessionCookie(response);
    response.setHeader('Clear-Site-Data', '"cache"');
  }

  @Get('me')
  @ApiOperation({ summary: 'The signed-in user, preferences and households' })
  @ApiOkResponse({ type: MeResponseDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  getMe(@SignedIn() session: SignedInSession): Promise<MeResponseDto> {
    return this.auth.me(session.userId);
  }
}
