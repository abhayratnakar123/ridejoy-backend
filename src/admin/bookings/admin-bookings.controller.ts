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
import type { Request } from 'express';
import { AdminGuard } from '../auth/admin.guard';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { AdminBookingsService } from './admin-bookings.service';
import { BookingListQueryDto } from './dto/booking-list-query.dto';
import { RefundBookingBodyDto } from './dto/refund-booking.body.dto';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

@Controller('admin/bookings')
@UseGuards(AdminGuard)
export class AdminBookingsController {
  constructor(private readonly svc: AdminBookingsService) {}

  @Get()
  list(@Query() q: BookingListQueryDto): Promise<unknown> {
    return this.svc.list(q);
  }

  // Must be declared before ':id' so the literal path isn't captured as an id.
  @Get('disputed')
  disputed(): Promise<unknown> {
    return this.svc.disputed();
  }

  @Get(':id')
  detail(@Param('id') id: string): Promise<unknown> {
    return this.svc.detail(id);
  }

  /**
   * The policy this booking was taken under, what it implies, and what is left
   * to refund — so an ad-hoc refund is judged on the same basis as one decided
   * from the refund queue.
   */
  @Get(':id/refund-context')
  refundContext(@Param('id') id: string): Promise<unknown> {
    return this.svc.refundContext(id);
  }

  @Post(':id/refund')
  async refund(
    @Param('id') id: string,
    @Body() body: RefundBookingBodyDto,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.refund(
      id,
      body.amount_cents,
      body.reason,
      req.user.sub,
      req.ip ?? null,
      body.expected_already_refunded_cents,
    );
    return { ok: true };
  }
}
