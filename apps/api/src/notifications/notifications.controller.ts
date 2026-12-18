import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { SignedIn, type SignedInSession } from '../auth/session/auth.guard.js';
import { problemResponse } from '../openapi/problem-response.js';
import {
  NotificationDto,
  NotificationListResponseDto,
  NotificationUpdateRequestDto,
} from './dto/notification.dto.js';
import { NotificationInbox } from './notification-inbox.service.js';

const unauthenticated = problemResponse('UNAUTHENTICATED');
const csrfInvalid = problemResponse('CSRF_INVALID');

/**
 * The signed-in user's notifications from all their households (S18, ADR 0026). They belong to the
 * user, so these routes have no household in the path; the service checks the household rights of
 * each notification when it is read.
 */
@ApiTags('notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly inbox: NotificationInbox) {}

  @Get()
  @ApiOperation({
    summary: 'The own notifications',
    description:
      'Newest first, of every household of the user, at most 80. Only those whose area the user may see now in that household (ADR 0011). `kind` and `params`: the web app renders the text.',
  })
  @ApiOkResponse({ type: NotificationListResponseDto })
  @ApiResponse({ status: 401, ...unauthenticated })
  list(@SignedIn() session: SignedInSession): Promise<NotificationListResponseDto> {
    return this.inbox.list(session.userId);
  }

  @Patch(':notificationId')
  @ApiParam({ name: 'notificationId', format: 'uuid' })
  @ApiOperation({
    summary: 'Mark a notification as read',
    description: 'One that was read keeps the time it was first read.',
  })
  @ApiOkResponse({ type: NotificationDto })
  @ApiResponse({ status: 400, ...problemResponse('VALIDATION_FAILED: read is not true.') })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  @ApiResponse({
    status: 404,
    ...problemResponse(
      'NOT_FOUND: no such notification of this user, or one the user may no longer see (another user’s look the same).',
    ),
  })
  markRead(
    @SignedIn() session: SignedInSession,
    @Param('notificationId') id: string,
    @Body() dto: NotificationUpdateRequestDto,
  ): Promise<NotificationDto> {
    return this.inbox.markRead(session.userId, id, dto);
  }

  @Post('read-all')
  @HttpCode(204)
  @ApiOperation({ summary: 'Mark every own notification as read' })
  @ApiNoContentResponse({ description: 'Every notification the user may see is read.' })
  @ApiResponse({ status: 401, ...unauthenticated })
  @ApiResponse({ status: 403, ...csrfInvalid })
  async markAllRead(@SignedIn() session: SignedInSession): Promise<void> {
    await this.inbox.markAllRead(session.userId);
  }
}
