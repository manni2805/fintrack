import { ErrorCode } from '@fintrack/shared';
import { Body, Controller, Get, Header, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { ApiException } from '../http/api-exception.js';
import { clientAddress } from '../http/client-address.js';
import { isForeignRead } from '../http/cross-site.js';
import { problemResponse } from '../openapi/problem-response.js';
import { AuthService } from './auth.service.js';
import { CsrfResponseDto } from './dto/csrf-response.dto.js';
import { LoginRequestDto } from './dto/login-request.dto.js';
import { MeResponseDto } from './dto/me-response.dto.js';
import { SignInResponseDto } from './dto/sign-in-response.dto.js';
import { RateLimiter, perAddress } from './rate-limit/rate-limiter.js';
import { RATE_LIMITS } from './rate-limit/rate-limits.js';
import { SignedIn, type SignedInSession } from './session/auth.guard.js';
import { Public } from './session/public.decorator.js';
import { SessionService, clearSessionCookie, setSessionCookie } from './session/session.service.js';
import { SignInCompletionService } from './sign-in/sign-in-completion.service.js';
import { deriveCsrfToken } from './session/tokens.js';

const unauthenticated = problemResponse('UNAUTHENTICATED: no signed-in session.');
const csrfInvalid = problemResponse('CSRF_INVALID: wrong origin or missing CSRF token.');

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly signIn: SignInCompletionService,
    private readonly limiter: RateLimiter,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /**
   * The CSRF token of the current session (ADR 0012). Without a valid session it creates an
   * anonymous pre-session (2 hours) and sets its cookie: the one deliberate GET with a side effect.
   * A request known to come from another site gets no pre-session (403 CSRF_INVALID), so another
   * site cannot use a visitor's browser to use up the visitor's pre-session limit.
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
    status: 403,
    ...problemResponse('CSRF_INVALID: a new pre-session requested from another site.'),
  })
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
      const headers = {
        origin: request.headers.origin,
        secFetchSite: request.headers['sec-fetch-site'],
      };
      if (isForeignRead(headers, this.config.appOrigin)) {
        throw new ApiException(403, ErrorCode.CSRF_INVALID);
      }
      const ip = clientAddress(request);
      await this.limiter.consume([perAddress(RATE_LIMITS.preSessionIp, ip)], ip);
      const started = await this.sessions.startAnonymous();
      setSessionCookie(response, started);
      this.sessions.replaceCurrent(request, started);
      session = started;
    }
    return { csrfToken: deriveCsrfToken(session.token) };
  }

  /** Sign-in with e-mail and password; a new session replaces the current one (rotation). */
  @Public()
  @Post('login')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Sign in',
    description:
      'Public; needs the CSRF token of the current (pre-)session. Sets a new `__Host-fintrack_session`; afterwards fetch the new CSRF token. The browser is signed in only with status `signedIn`.',
  })
  @ApiOkResponse({ type: SignInResponseDto })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED') })
  @ApiResponse({
    status: 401,
    ...problemResponse('INVALID_CREDENTIALS: the same answer for any wrong e-mail or password.'),
  })
  @ApiResponse({
    status: 403,
    ...problemResponse(
      'CSRF_INVALID: wrong origin or missing CSRF token. ACCOUNT_DEACTIVATED: the password is right, but the administrator has deactivated the account.',
    ),
  })
  @ApiResponse({ status: 429, ...problemResponse('RATE_LIMITED, with Retry-After.') })
  async login(
    @Body() dto: LoginRequestDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SignInResponseDto> {
    return this.signIn.deliver(await this.auth.login(dto, request), request, response);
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
