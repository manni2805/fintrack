import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { MeUserDto } from '../auth/dto/me-response.dto.js';
import { SignedIn, type SignedInSession } from '../auth/session/auth.guard.js';
import { clearSessionCookie } from '../auth/session/session.service.js';
import { problemResponse } from '../openapi/problem-response.js';
import {
  PreferencesResponseDto,
  PreferencesUpdateRequestDto,
  ProfileUpdateRequestDto,
  SessionInfoDto,
  SessionParamsDto,
} from './dto/account.dto.js';
import { ProfileService } from './profile.service.js';
import { SessionsService } from './sessions.service.js';

const unauthenticated = problemResponse('UNAUTHENTICATED');
const csrfInvalid = problemResponse('CSRF_INVALID');

/** The signed-in user's own profile, preferences and sessions (S15, S16, B17). */
@ApiTags('me')
@Controller('me')
export class MeController {
  constructor(
    private readonly profile: ProfileService,
    private readonly sessions: SessionsService,
  ) {}

  @Patch()
  @ApiOperation({
    summary: 'Change the own display name',
    description: 'Username, photo and e-mail address come later.',
  })
  @ApiOkResponse({ type: MeUserDto })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED') })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  updateProfile(
    @SignedIn() session: SignedInSession,
    @Body() dto: ProfileUpdateRequestDto,
  ): Promise<MeUserDto> {
    return this.profile.updateProfile(session.userId, dto);
  }

  @Get('preferences')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'The own preferences' })
  @ApiOkResponse({ type: PreferencesResponseDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  getPreferences(@SignedIn() session: SignedInSession): Promise<PreferencesResponseDto> {
    return this.profile.preferences(session.userId);
  }

  @Patch('preferences')
  @ApiOperation({
    summary: 'Change the own preferences',
    description:
      'Only the fields sent change; notification settings are merged per key. Page views and layouts come with their screens.',
  })
  @ApiOkResponse({ type: PreferencesResponseDto })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED') })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({
    status: 404,
    ...problemResponse('NOT_FOUND: the user is not a member of that household.'),
  })
  updatePreferences(
    @SignedIn() session: SignedInSession,
    @Body() dto: PreferencesUpdateRequestDto,
  ): Promise<PreferencesResponseDto> {
    return this.profile.updatePreferences(session.userId, dto);
  }

  @Get('sessions')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'The own signed-in sessions, the current one first' })
  @ApiOkResponse({ type: [SessionInfoDto] })
  @ApiResponse({ status: 401, ...unauthenticated })
  listSessions(@SignedIn() session: SignedInSession): Promise<SessionInfoDto[]> {
    return this.sessions.list(session);
  }

  @Delete('sessions')
  @HttpCode(204)
  @ApiOperation({ summary: 'End every other session ("Sign out everywhere else")' })
  @ApiNoContentResponse({ description: 'Every other session ended.' })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({ status: 429, ...problemResponse('RATE_LIMITED, with Retry-After.') })
  async endOtherSessions(
    @SignedIn() session: SignedInSession,
    @Req() request: Request,
  ): Promise<void> {
    await this.sessions.endOthers(session, request);
  }

  @Delete('sessions/:publicId')
  @HttpCode(204)
  @ApiOperation({
    summary: 'End one of the own sessions',
    description:
      'Ending the current session signs out: the cookie is cleared, `Clear-Site-Data: "cache"`.',
  })
  @ApiNoContentResponse({ description: 'Session ended.' })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED: publicId is not a UUID.') })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({
    status: 404,
    ...problemResponse('NOT_FOUND: no such session of this user (another user’s look the same).'),
  })
  @ApiResponse({ status: 429, ...problemResponse('RATE_LIMITED, with Retry-After.') })
  async endSession(
    @SignedIn() session: SignedInSession,
    @Param() params: SessionParamsDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const { current } = await this.sessions.end(params.publicId, session, request);
    if (current) {
      clearSessionCookie(response);
      response.setHeader('Clear-Site-Data', '"cache"');
    }
  }
}
