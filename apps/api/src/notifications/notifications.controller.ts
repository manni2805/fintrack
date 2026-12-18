import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SignedIn, type SignedInSession } from '../auth/session/auth.guard.js';
import { problemResponse } from '../openapi/problem-response.js';
import { NotificationListResponseDto } from './dto/notification.dto.js';
import { NotificationInbox } from './notification-inbox.service.js';

const unauthenticated = problemResponse('UNAUTHENTICATED');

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
}
