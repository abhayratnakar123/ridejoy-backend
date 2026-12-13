import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminGuard } from '../auth/admin.guard';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { AdminContactService } from './admin-contact.service';
import {
  AdminTicketAssignDto,
  AdminTicketReplyDto,
  AdminTicketStatusDto,
  AdminTicketUpdateDto,
  ListTicketsQueryDto,
} from './dto/admin-ticket.dto';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

@ApiTags('Admin - Support Tickets')
@Controller('admin/contact')
@UseGuards(AdminGuard)
@ApiBearerAuth()
export class AdminContactController {
  constructor(private readonly svc: AdminContactService) {}

  @Get('tickets')
  @ApiOperation({ summary: 'List support tickets (defaults to active ones)' })
  list(@Query() q: ListTicketsQueryDto, @Req() req: AuthedRequest) {
    return this.svc.list(q, req.user.sub);
  }

  // Declared before `tickets/:id` so the static path wins.
  @Get('tickets/summary')
  @ApiOperation({
    summary: 'Ticket counts per status, plus unassigned and urgent',
  })
  summary() {
    return this.svc.summary();
  }

  @Get('tickets/:id')
  @ApiOperation({
    summary: 'Ticket detail with requester account and full timeline',
  })
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.detail(id);
  }

  @Post('tickets/:id/replies')
  @ApiOperation({ summary: 'Reply to the requester, or add an internal note' })
  async reply(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminTicketReplyDto,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.reply(id, req.user, dto, req.ip ?? null);
    return { ok: true };
  }

  @Post('tickets/:id/status')
  @ApiOperation({ summary: 'Change ticket status' })
  async setStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminTicketStatusDto,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.setStatus(id, req.user, dto, req.ip ?? null);
    return { ok: true };
  }

  @Post('tickets/:id/assign')
  @ApiOperation({ summary: 'Assign the ticket to yourself, or unassign it' })
  async assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminTicketAssignDto,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.assign(id, req.user, dto, req.ip ?? null);
    return { ok: true };
  }

  @Patch('tickets/:id')
  @ApiOperation({ summary: 'Change priority and/or category' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminTicketUpdateDto,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.update(id, req.user, dto);
    return { ok: true };
  }
}
