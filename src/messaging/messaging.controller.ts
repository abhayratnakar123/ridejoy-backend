import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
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
import { Throttle } from '@nestjs/throttler';
import { MessagingService } from './messaging.service';
import { JwtAuthGuard } from '../modules/auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CreateConversationDto } from './dto/create-conversation.dto';
import { SendMessageDto } from './dto/send-message.dto';
import {
  ListConversationsQueryDto,
  ListMessagesQueryDto,
} from './dto/list-messages.query.dto';

@ApiTags('Messaging')
@Controller('conversations')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class MessagingController {
  constructor(private readonly messaging: MessagingService) {}

  @Post()
  @ApiOperation({
    summary: 'Start or reuse a conversation',
    description:
      'Idempotent, and there is exactly one thread per traveler-host pair: propertyId, bookingId and hostId all resolve to the same conversation, they only set what it is currently about. An optional first message is sent atomically.',
  })
  @ApiResponse({
    status: 201,
    description: 'Conversation (created or existing)',
  })
  @ApiResponse({ status: 403, description: 'Not allowed to open this thread' })
  create(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateConversationDto,
  ) {
    return this.messaging.getOrCreateConversation(userId, dto);
  }

  @Get()
  @ApiOperation({
    summary: 'List my conversations',
    description:
      'role=traveler returns threads where I am the guest; role=host returns threads for listings I own or co-host.',
  })
  list(
    @CurrentUser('id') userId: string,
    @Query() query: ListConversationsQueryDto,
  ) {
    return this.messaging.listConversations(userId, query);
  }

  @Post('presence')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Website heartbeat: "I am here" (every ~30s while the tab is open)',
  })
  presence(@CurrentUser('id') userId: string) {
    return this.messaging.presenceBeat(userId, true);
  }

  @Post('presence/leave')
  @ApiOperation({
    summary: 'Website tab closed or hidden: show me offline now',
  })
  presenceLeave(@CurrentUser('id') userId: string) {
    return this.messaging.presenceBeat(userId, false);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Unread totals for the app badge' })
  unreadCount(@CurrentUser('id') userId: string) {
    return this.messaging.unreadCount(userId);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Conversation header (other party, property, booking)',
  })
  @ApiParam({ name: 'id', description: 'Conversation UUID' })
  get(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.messaging.getConversation(userId, id);
  }

  @Get(':id/messages')
  @ApiOperation({
    summary: 'List messages, newest first',
    description:
      'Cursor-paginated: pass `before` = createdAt of the oldest message you hold.',
  })
  messages(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListMessagesQueryDto,
  ) {
    return this.messaging.listMessages(userId, id, query);
  }

  @Post(':id/messages')
  // Chat is the cheapest endpoint to abuse — cap it well above human typing speed
  // but far below what a script would push.
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Send a message' })
  @ApiResponse({ status: 201, description: 'The stored message' })
  @ApiResponse({
    status: 403,
    description: 'Not a participant, or thread blocked',
  })
  send(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendMessageDto,
  ) {
    return this.messaging.sendMessage(userId, id, dto);
  }

  @Post(':id/read')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark the thread read (clears my unread count)' })
  read(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.messaging.markRead(userId, id);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @ApiOperation({ summary: 'Archive the thread for me' })
  archive(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.messaging.setArchived(userId, id, true);
  }

  @Delete(':id/archive')
  @HttpCode(200)
  @ApiOperation({ summary: 'Un-archive the thread for me' })
  unarchive(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.messaging.setArchived(userId, id, false);
  }

  @Post(':id/mute')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mute push notifications for this thread' })
  mute(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.messaging.setMuted(userId, id, true);
  }

  @Delete(':id/mute')
  @HttpCode(200)
  @ApiOperation({ summary: 'Unmute this thread' })
  unmute(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.messaging.setMuted(userId, id, false);
  }

  @Post(':id/block')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Block the thread',
    description: 'Freezes new messages both ways. History stays readable.',
  })
  block(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.messaging.setBlocked(userId, id, true);
  }

  @Delete(':id/block')
  @HttpCode(200)
  @ApiOperation({ summary: 'Unblock (only the blocker may do this)' })
  unblock(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.messaging.setBlocked(userId, id, false);
  }
}

@ApiTags('Messaging')
@Controller('messages')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class MessagesController {
  constructor(private readonly messaging: MessagingService) {}

  @Delete(':id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Delete my own message (soft delete)' })
  remove(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.messaging.softDeleteMessage(userId, id);
  }
}
