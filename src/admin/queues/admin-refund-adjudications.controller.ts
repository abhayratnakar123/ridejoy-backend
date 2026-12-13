import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AdminGuard } from '../auth/admin.guard';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { AdminRefundAdjudicationsService } from './admin-refund-adjudications.service';
import { DecideRefundBodyDto } from './dto/decide-refund.body.dto';
import { RefundAdjudicationStatus } from '../../bookings/entities/booking-refund-adjudication.entity';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

@ApiTags('Admin — Refund Adjudications')
@ApiBearerAuth()
@Controller('admin/refund-adjudications')
@UseGuards(AdminGuard)
export class AdminRefundAdjudicationsController {
  constructor(private readonly svc: AdminRefundAdjudicationsService) {}

  @Get('queue')
  queue(
    @Query('status') status?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
    @Query('q') q?: string,
  ) {
    const statuses = status
      ? (status.split(',') as RefundAdjudicationStatus[])
      : undefined;
    const parsedLimit = limit
      ? Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100)
      : 50;
    return this.svc.queue(statuses, cursor, parsedLimit, q);
  }

  // Declared after 'queue' so the literal path isn't captured as an id.
  @Get(':adjudicationId')
  detail(@Param('adjudicationId') adjudicationId: string) {
    return this.svc.detail(adjudicationId);
  }

  @Post(':adjudicationId/decide')
  decide(
    @Param('adjudicationId') adjudicationId: string,
    @Body() body: DecideRefundBodyDto,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.decide(
      adjudicationId,
      body.refund_amount_cents,
      body.reason,
      req.user.sub,
      req.ip ?? null,
    );
  }
}
