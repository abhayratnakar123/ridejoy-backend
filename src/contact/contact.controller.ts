import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Public } from '../common/decorators/public.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { OptionalJwtAuthGuard } from '../modules/auth/guards/optional-jwt-auth.guard';
import { ContactService } from './contact.service';
import { CreateContactQueryDto } from './dto/create-contact-query.dto';
import { TicketReplyDto } from './dto/ticket-reply.dto';
import { CreateTravelerFeedbackDto } from './dto/create-traveler-feedback.dto';
import { Throttle } from '@nestjs/throttler';

@ApiTags('Contact')
@Controller('contact')
export class ContactController {
  constructor(private readonly contactService: ContactService) {}

  @Post()
  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Open a support ticket',
    description:
      'Public. When the request carries a valid user JWT the ticket is linked to that account, ' +
      'which is what lets the user track it under GET /contact/tickets. ' +
      'Returns the ticket number to show the user.',
  })
  @ApiResponse({ status: 201, description: 'Ticket opened' })
  @ApiResponse({ status: 400, description: 'Validation error' })
  async submit(@Body() dto: CreateContactQueryDto, @Req() req: Request) {
    const userId = (req.user as { id?: string } | null | undefined)?.id ?? null;
    return this.contactService.create(dto, userId);
  }

  @Post('feedback')
  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Send answers to the traveler "help us get better" questions',
    description:
      'Public. Lands in the admin contact queue under the Feedback category; only the team is emailed.',
  })
  @ApiResponse({ status: 201, description: 'Saved' })
  @ApiResponse({
    status: 400,
    description: 'Validation error or nothing answered',
  })
  async feedback(@Body() dto: CreateTravelerFeedbackDto, @Req() req: Request) {
    const userId = (req.user as { id?: string } | null | undefined)?.id ?? null;
    return this.contactService.createFeedback(dto, userId);
  }

  @Get('tickets')
  @ApiBearerAuth()
  @ApiOperation({
    summary: "The signed-in user's support tickets",
    description:
      'Most recently active first. Only tickets opened while signed in are listed.',
  })
  async listMine(@CurrentUser('id') userId: string) {
    return this.contactService.listMine(userId);
  }

  @Get('tickets/:ticketNumber')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'One of the signed-in user’s tickets, with its timeline',
    description:
      'The timeline has the opening, replies from both sides and status changes. Internal admin notes are never included.',
  })
  @ApiResponse({ status: 404, description: 'No such ticket for this user' })
  async getMine(
    @CurrentUser('id') userId: string,
    @Param('ticketNumber') ticketNumber: string,
  ) {
    return this.contactService.getMine(userId, ticketNumber);
  }

  @Post('tickets/:ticketNumber/replies')
  @ApiBearerAuth()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Reply on one of the signed-in user’s tickets',
    description:
      'A ticket waiting on the user, or marked resolved, goes back to support. Closed tickets reject replies (400).',
  })
  @ApiResponse({ status: 201, description: 'Updated ticket with its timeline' })
  @ApiResponse({ status: 400, description: 'Ticket is closed' })
  @ApiResponse({ status: 404, description: 'No such ticket for this user' })
  async reply(
    @CurrentUser('id') userId: string,
    @Param('ticketNumber') ticketNumber: string,
    @Body() dto: TicketReplyDto,
  ) {
    return this.contactService.reply(userId, ticketNumber, dto.body);
  }
}
