import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { NotificationsService } from './notifications.service';
import { JwtAuthGuard } from '../modules/auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import {
  ListNotificationsQueryDto,
  RoleQueryDto,
} from './dto/list-notifications.query.dto';

@ApiTags('Notifications')
@Controller('notifications')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOperation({
    summary: 'List my notifications (newest first)',
    description:
      'The in-app inbox — everything pushed to the phone is listed here too. Each item carries what the app needs to open the right screen on tap: `type` (the routing vocabulary the push uses, e.g. host_booking_request, traveler_new_message), `role` (which shell to open it in), `bookingId`, `conversationId` and the canonical `link`. `isImportant` is true for booking events. Pass `role` for the host or traveler inbox, `unreadOnly` / `important` to filter, and `before` (the previous page’s `nextCursor`) to page.',
  })
  @ApiResponse({
    status: 200,
    schema: {
      example: {
        items: [
          {
            id: '6f0c…',
            type: 'host_booking_request',
            role: 'host',
            title: 'New booking request 📩',
            body: 'Sarah requested Cedar Ridge Barn for Sep 26 → Sep 27. Approve or decline.',
            bookingId: '3b1a…',
            conversationId: null,
            link: 'https://www.ridejoy.com/host/booking/3b1a…',
            data: { type: 'host_booking_request', role: 'host' },
            isImportant: true,
            isRead: false,
            readAt: null,
            createdAt: '2026-09-24T10:53:00.000Z',
          },
        ],
        hasMore: false,
        nextCursor: null,
      },
    },
  })
  list(
    @CurrentUser('id') userId: string,
    @Query() query: ListNotificationsQueryDto,
  ) {
    return this.notifications.list(userId, query);
  }

  @Get('unread-count')
  @ApiOperation({
    summary: 'Unread totals for the notification badge',
    description:
      '`host` and `traveler` include role-less notices, so they can add up to more than `total`. `important` counts unread booking notifications.',
  })
  unreadCount(@CurrentUser('id') userId: string) {
    return this.notifications.unreadCount(userId);
  }

  @Post('read-all')
  @ApiOperation({
    summary: 'Mark all my notifications read',
    description: 'Pass `role` to clear only that inbox.',
  })
  readAll(@CurrentUser('id') userId: string, @Query() query: RoleQueryDto) {
    return this.notifications.markAllRead(userId, query.role);
  }

  @Patch(':id/read')
  @ApiOperation({
    summary: 'Mark one notification read',
    description:
      'Call when the user taps it. Idempotent. Pushes carry the same id as `data.notificationId`, so a tap on the push can be marked read too.',
  })
  @ApiParam({ name: 'id', description: 'Notification UUID' })
  @ApiResponse({ status: 404, description: 'Not found, or not yours' })
  markRead(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notifications.markRead(userId, id);
  }
}
