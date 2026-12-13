import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AdminGuard } from '../auth/admin.guard';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { AdminConversationsService } from './admin-conversations.service';
import {
  ConversationListQueryDto,
  ConversationMessagesQueryDto,
} from './dto/conversation-list-query.dto';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

/**
 * Read-only traveler ↔ host messaging for the admin console.
 *
 *   GET admin/conversations       every thread, newest activity first
 *   GET admin/conversations/:id   one thread: parties, the booking requests
 *                                 between them, and the full message history
 */
@Controller('admin/conversations')
@UseGuards(AdminGuard)
export class AdminConversationsController {
  constructor(private readonly svc: AdminConversationsService) {}

  @Get()
  list(@Query() q: ConversationListQueryDto): Promise<unknown> {
    return this.svc.list(q);
  }

  @Get(':id')
  detail(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: ConversationMessagesQueryDto,
    @Req() req: AuthedRequest,
  ): Promise<unknown> {
    return this.svc.detail(id, q, req.user.sub, req.ip ?? null);
  }
}
